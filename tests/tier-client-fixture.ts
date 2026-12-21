/** Shared popup fixture and deferred helpers for browser tier-client specs. */

import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { apply } from '../src/client/index.ts'
import { TIER_CONTRIBUTION, type TierView } from '../src/client/tier-contract.ts'
import { must } from './must.ts'

export const CLIENT_ROUTE = {
  provider: 'example-provider',
  model: 'example-alias',
  reasoningEffort: 'high',
}
export const CLIENT_SESSION = { sessionId: 'example-session' }
export const CLIENT_CHOICES = [
  { id: 'auto', name: 'Auto', description: 'Account service tier' },
  { id: 'default', name: 'Standard', description: 'Standard processing' },
  { id: 'priority', name: 'Fast', description: 'Higher usage cost; subject to account access' },
]
export const CLIENT_PRIVATE_FAILURE = '/private/example-token'
export const CLIENT_READ_FAILURE = 'Could not load service tiers; reopen /service-tier to retry'
export const CLIENT_SAVE_FAILURE =
  'Could not confirm service tier; check writable shared storage, then reopen /service-tier before retrying'

export const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

/** Mirrors the published popupSelect contract; no unavailable disabled-row extension. */
export interface ClientOption {
  readonly id: string
  readonly label: string
  readonly detail?: string
  readonly active?: boolean
}

export interface ClientCommand {
  name: string
  available(session: typeof CLIENT_SESSION): boolean
  ui: {
    kind: 'popupSelect'
    searchLabels(): { placeholder: string; empty: string; noResults: string }
    options(session: typeof CLIENT_SESSION, signal: AbortSignal): Promise<readonly ClientOption[]>
    onSelect(option: ClientOption, session: typeof CLIENT_SESSION): void | Promise<void>
  }
}

/** Deferred transport results expose real cancellation races without sleeps. */
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

/** Fake Remote tier port recording reads and writes while preserving capability state. */
function createRemoteDouble(reads: unknown[][], writes: unknown[][], initialView: TierView) {
  let view = initialView
  let mounts = 0
  const remote = {
    async $mount(contribution: unknown) {
      assert.equal(contribution, TIER_CONTRIBUTION)
      mounts++
      return async () => {
        mounts--
      }
    },
    providerExtraTiers: {
      async describe(...args: unknown[]): Promise<unknown> {
        reads.push(args)
        return { ok: true, value: view }
      },
      async select(...args: unknown[]): Promise<unknown> {
        writes.push(args)
        view = {
          choices: CLIENT_CHOICES,
          ...(args[2] === undefined ? {} : { current: args[2] as string }),
        }
        return { ok: true, value: undefined }
      },
    },
  }
  return {
    remote,
    mounts: () => mounts,
    setView: (next: TierView) => {
      view = next
    },
  }
}

/** Only external services are faked; selections and lifecycle flow through the contribution. */
export async function createTierClientFixture(t: TestContext) {
  const ctx = new Context()
  const commands = new Map<string, ClientCommand>()
  const writes: unknown[][] = []
  const reads: unknown[][] = []
  const listeners = new Set<() => void>()
  const dismissed: string[] = []
  let current: typeof CLIENT_ROUTE | null = { ...CLIENT_ROUTE }
  let routable: boolean | null = true
  let addressed = false
  const remoteDouble = createRemoteDouble(reads, writes, { choices: CLIENT_CHOICES })
  const snapshot = () => ({ current, routable })
  const directory = {
    async load() {
      return snapshot()
    },
    store: {
      getSnapshot: snapshot,
      subscribe(listener: () => void) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
    },
  }
  ctx.provide('remote', remoteDouble.remote as never)
  ctx.provide('remote.providerExtraTiers', remoteDouble.remote.providerExtraTiers as never)
  ctx.provide('sessions', { subagentAddress: () => (addressed ? {} : undefined) } as never)
  let resident = directory
  ctx.provide('modelDirectories', { directoryFor: () => resident } as never)
  ctx.provide('commandUi', {
    register(command: ClientCommand) {
      assert.equal(commands.has(command.name), false)
      commands.set(command.name, command)
      return () => {
        commands.delete(command.name)
      }
    },
    dismiss(name: string) {
      dismissed.push(name)
    },
  } as never)
  const fork = ctx.plugin(apply)
  await settle()
  t.after(() => fork.dispose())
  const signal = new AbortController()
  const command = () => {
    assert.ok(commands.has('service-tier'), 'register a stock commandUi contribution')
    return must(commands.get('service-tier'))
  }
  return {
    ctx,
    remote: remoteDouble.remote,
    commands,
    command,
    writes,
    reads,
    fork,
    signal,
    directory,
    listeners,
    dismissed,
    open: () => command().ui.options(CLIENT_SESSION, signal.signal),
    pick: (option: ClientOption, session = CLIENT_SESSION) =>
      Promise.resolve(command().ui.onSelect(option, session)),
    setView: remoteDouble.setView,
    setRoute(next: typeof CLIENT_ROUTE | null, available: boolean | null = true) {
      current = next
      routable = available
      for (const listener of [...listeners]) listener()
    },
    setAddressed(value: boolean) {
      addressed = value
    },
    mounts: remoteDouble.mounts,
    replaceSessionScope() {
      resident = { ...directory }
    },
  }
}
