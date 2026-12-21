/** Browser command UI and Remote mount for per-model service-tier selection. */

import type { Context } from '@deepseek-ai/cordis'
import {
  INVALID_TIER_WIRE,
  parseTierIdentity,
  parseTierView,
  parseTierVoid,
  TIER_CONTRIBUTION,
  TIER_DEFAULT,
  TIER_NAMESPACE,
  TIER_SAVE_ERROR,
  type TierView,
} from './tier-contract.ts'
import { REMOTE_SERVICE, resultValue } from './wire.ts'

const COMMAND_NAME = 'service-tier'
const READ_ERROR = 'Could not load service tiers; reopen /service-tier to retry'
const INVALID_CHOICE = 'Invalid service tier selection'
const ROW_LABEL = 'Service tier'
const DEFAULT_LABEL = 'Provider default'
const COMMAND_SERVICE = 'commandUi'
const MODEL_SERVICE = 'modelDirectories'
const SESSION_SERVICE = 'sessions'
const TIER_REMOTE_SERVICE = `${REMOTE_SERVICE}.${TIER_NAMESPACE}`
const UNAVAILABLE = 'Service tiers are unavailable for this model or session'
const STALE_ROUTE = 'Model changed; reopen /service-tier before saving'
const COMMAND_DESCRIPTION = 'Choose the current model’s shared service tier'
const SEARCH_PLACEHOLDER = 'Search service tiers'
const NO_RESULTS = 'No matching service tiers'

interface ClientSession {
  readonly sessionId: string
}

interface SelectOption {
  readonly id: string
  readonly label: string
  readonly detail?: string
  readonly active?: boolean
}

interface CommandUi {
  register(contribution: {
    name: string
    label(): string
    description(): string
    available(session: ClientSession): boolean
    ui: {
      kind: 'popupSelect'
      searchLabels(): { placeholder: string; empty: string; noResults: string }
      options(session: ClientSession, signal: AbortSignal): Promise<readonly SelectOption[]>
      onSelect(option: SelectOption, session: ClientSession): Promise<void>
    }
  }): () => void
  dismiss(name: string): void
}

interface ModelState {
  current: { provider: string; model: string } | null
  routable: boolean | null
}

interface ModelDirectories {
  directoryFor(sessionId: string): {
    load(): Promise<ModelState>
    store: { getSnapshot(): ModelState; subscribe(listener: () => void): () => void }
  }
}

interface Sessions {
  subagentAddress(sessionId: string): unknown
}

export interface TierRemotePort {
  $mount(contribution: unknown): Promise<() => Promise<void>>
  providerExtraTiers: {
    describe(provider: string, model: string, signal?: AbortSignal): Promise<unknown>
    select(
      provider: string,
      model: string,
      tier: string | undefined,
      signal?: AbortSignal,
    ): Promise<unknown>
  }
}

/** The save a menu row runs when chosen, kept by option so a stale row cannot act on another session. */
interface TierSelection {
  readonly sessionId: string
  select(): Promise<void>
}

/** What one opening of the menu reads, and the lifetimes that can cancel it. */
interface TierMenu {
  readonly models: ModelDirectories
  readonly tiers: TierRemotePort['providerExtraTiers']
  readonly selections: WeakMap<SelectOption, TierSelection>
  readonly available: (session: ClientSession) => boolean
  readonly lifetime: AbortSignal
  readonly registered: AbortSignal
}

/** Build the option rows for one opening and bind each row to its captured route. */
function buildMenuOptions(
  menu: TierMenu,
  view: TierView,
  sessionId: string,
  provider: string,
  model: string,
  signal: AbortSignal,
  opening: AbortController,
  checkRoute: () => void,
): SelectOption[] {
  const options: SelectOption[] = [
    { id: TIER_DEFAULT, label: DEFAULT_LABEL, active: view.current === undefined },
    ...view.choices.map((choice) => ({
      id: choice.id,
      label: choice.name,
      detail: choice.description,
      active: view.current === choice.id,
    })),
  ]
  for (const option of options) {
    const tier = option.id === TIER_DEFAULT ? undefined : option.id
    menu.selections.set(option, {
      sessionId,
      async select() {
        checkRoute()
        try {
          parseTierVoid(
            resultValue(
              await menu.tiers.select(provider, model, tier, signal),
              TIER_SAVE_ERROR,
              INVALID_TIER_WIRE,
            ),
          )
        } catch {
          signal.throwIfAborted()
          throw new Error(TIER_SAVE_ERROR)
        }
        checkRoute()
        // The stock shell does not abort its signal on successful selection.
        opening.abort()
      },
    })
  }
  return options
}

/** Open the menu for the session's current route; any route change after this cancels its rows. */
async function openTierMenu(
  menu: TierMenu,
  session: ClientSession,
  requestSignal: AbortSignal,
): Promise<SelectOption[]> {
  const opening = new AbortController()
  const signal = AbortSignal.any([requestSignal, menu.lifetime, menu.registered, opening.signal])
  signal.throwIfAborted()
  if (!menu.available(session)) return []
  const directory = menu.models.directoryFor(session.sessionId)
  const current = directory.store.getSnapshot().current
  // The menu has nothing to offer until the session has chosen a model.
  if (!current) return []
  const provider = parseTierIdentity(current.provider)
  const model = parseTierIdentity(current.model)
  const invalidate = () => {
    const latest = directory.store.getSnapshot().current
    try {
      if (
        menu.available(session) &&
        menu.models.directoryFor(session.sessionId) === directory &&
        latest?.provider === provider &&
        latest.model === model
      )
        return
    } catch {
      /* A removed session scope must not retain permission to write. */
    }
    opening.abort(new Error(STALE_ROUTE))
  }
  const checkRoute = () => {
    invalidate()
    signal.throwIfAborted()
  }
  // A route that changes away and back still invalidates the original billing decision.
  const unsubscribe = directory.store.subscribe(invalidate)
  signal.addEventListener('abort', unsubscribe, { once: true })
  let view: TierView
  try {
    await directory.load()
    checkRoute()
    view = parseTierView(
      resultValue(
        await menu.tiers.describe(provider, model, signal),
        READ_ERROR,
        INVALID_TIER_WIRE,
      ),
    )
    checkRoute()
  } catch {
    const error: unknown = signal.aborted ? signal.reason : new Error(READ_ERROR)
    opening.abort()
    throw error
  }
  if (view.choices.length === 0) {
    opening.abort()
    return []
  }
  return buildMenuOptions(
    menu,
    view,
    session.sessionId,
    provider,
    model,
    signal,
    opening,
    checkRoute,
  )
}

/** Optional injection keeps older hosts inert and scopes command ownership to HMR lifetime. */
export function applyTierMenu(ctx: Context): void {
  ctx.inject([COMMAND_SERVICE, MODEL_SERVICE, SESSION_SERVICE, REMOTE_SERVICE], (owner) => {
    const command = owner.get(COMMAND_SERVICE) as CommandUi
    const models = owner.get(MODEL_SERVICE) as ModelDirectories
    const sessions = owner.get(SESSION_SERVICE) as unknown as Sessions
    const remote = owner.get(REMOTE_SERVICE) as TierRemotePort
    const lifetime = new AbortController()
    const selections = new WeakMap<SelectOption, TierSelection>()
    const available = (session: ClientSession): boolean => {
      if (sessions.subagentAddress(session.sessionId) !== undefined) return false
      const state = models.directoryFor(session.sessionId).store.getSnapshot()
      return state.current !== null && state.routable !== false
    }
    owner.effect(() => () => {
      lifetime.abort()
    })
    owner.effect(async () => {
      const unmount = await remote.$mount(TIER_CONTRIBUTION)
      if (lifetime.signal.aborted) return unmount
      try {
        // The dynamically mounted namespace needs its own declared Cordis dependency.
        const registration = owner.inject([TIER_REMOTE_SERVICE], (scope) => {
          const tiers = scope.get(TIER_REMOTE_SERVICE) as TierRemotePort['providerExtraTiers']
          const registered = new AbortController()
          scope.effect(() => () => {
            registered.abort()
          })
          scope.effect(() => {
            const unregister = command.register({
              name: COMMAND_NAME,
              label: () => ROW_LABEL,
              description: () => COMMAND_DESCRIPTION,
              available,
              ui: {
                kind: 'popupSelect',
                searchLabels: () => ({
                  placeholder: SEARCH_PLACEHOLDER,
                  empty: UNAVAILABLE,
                  noResults: NO_RESULTS,
                }),
                options: (session, requestSignal) =>
                  openTierMenu(
                    {
                      models,
                      tiers,
                      selections,
                      available,
                      lifetime: lifetime.signal,
                      registered: registered.signal,
                    },
                    session,
                    requestSignal,
                  ),
                async onSelect(option, session) {
                  const selection = selections.get(option)
                  if (selection === undefined || selection.sessionId !== session.sessionId)
                    throw new Error(INVALID_CHOICE)
                  await selection.select()
                },
              },
            })
            return () => {
              command.dismiss(COMMAND_NAME)
              unregister()
            }
          })
        })
        await registration
        return async () => {
          await registration.dispose()
          await unmount()
        }
      } catch (error) {
        await unmount()
        throw error
      }
    })
  })
}
