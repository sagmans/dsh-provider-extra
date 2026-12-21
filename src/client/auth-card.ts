/** Sign-in polling, hooks, and Models provider-card slot registration. */

import type { Context } from '@deepseek-ai/cordis'
import type * as ReactNamespace from 'react'
import {
  AUTH_CONTRIBUTION,
  AUTH_INVALID,
  AUTH_NAMESPACE,
  type AuthEntry,
  type AuthEvent,
  type AuthPrompt,
  parseAuthBoolean,
  parseAuthEntries,
  parseAuthPoll,
  parseAuthStart,
} from './auth-contract.ts'
import {
  EMPTY_FLOW,
  flowAction,
  ProviderSignInView,
  reactRuntime,
  reduceFlow,
} from './auth-views.ts'
import { REMOTE_SERVICE, resultValue } from './wire.ts'

const AUTH_REMOTE_SERVICE = `${REMOTE_SERVICE}.${AUTH_NAMESPACE}`
/** The Models page keys provider cards by the adapter family's settings namespace. */
const PI_AI_SETTINGS_NS = 'llm-pi-ai'
/** Routes whose OAuth flow this surface offers today; add an id after proving its flow. */
const SIGN_IN_PROVIDERS: readonly string[] = ['openai-codex']
/** A restart begins a fresh attempt list; attempts stay addressable while this page polls it. */
const AUTH_POLL_MS = 400
const AUTH_LIST_ERROR = 'Could not read sign-in state'
const AUTH_START_ERROR = 'Could not start sign-in'
const AUTH_POLL_ERROR = 'Sign-in stopped responding; close this panel and try again'
const AUTH_ANSWER_ERROR = 'Could not deliver that answer'

interface AuthRemotePort {
  list(): Promise<unknown>
  begin(key: string): Promise<unknown>
  poll(attemptId: string, cursor: number): Promise<unknown>
  answer(attemptId: string, promptId: string, value: string): Promise<unknown>
  decline(attemptId: string, promptId: string): Promise<unknown>
  cancel(attemptId: string): Promise<unknown>
}

interface MountableRemotePort {
  $mount(contribution: unknown): Promise<() => Promise<void>>
}

interface SlotsPort {
  inject(name: string, factory: () => () => void): void
  register(options: { name: string; key?: string }, component: unknown): () => void
}

interface ProviderCardShare {
  provider: {
    provider: string
    nativeAuth?: { oauth?: boolean; env?: readonly string[] }
  }
}

type AuthEventSink = (event: AuthEvent) => void
type FailureSink = (message: string) => void

/** Only a keyless OAuth route gets a sign-in control; a key field already covers the rest. */
function signInEligible(props: ProviderCardShare): boolean {
  const entry = props.provider
  return (
    entry !== undefined &&
    SIGN_IN_PROVIDERS.includes(entry.provider) &&
    entry.nativeAuth?.oauth === true &&
    (entry.nativeAuth.env?.length ?? 0) === 0
  )
}

/** Keep transport detail out of the panel while still naming what failed. */
function authFailure(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) return error.message
  return AUTH_POLL_ERROR
}

/** Clipboard access can fail without permission; the label reports which happened. */
async function copyToClipboard(value: string): Promise<'copied' | 'failed'> {
  try {
    await navigator.clipboard.writeText(value)
    return 'copied'
  } catch {
    return 'failed'
  }
}

/** Read and validate the flow list; an unavailable Host reads as no flows. */
async function readAuthEntries(auth: AuthRemotePort): Promise<readonly AuthEntry[]> {
  return parseAuthEntries(resultValue(await auth.list(), AUTH_LIST_ERROR, AUTH_INVALID))
}

/** Start one attempt and return the handle its poller uses. */
async function beginAttempt(auth: AuthRemotePort, key: string): Promise<string> {
  return parseAuthStart(resultValue(await auth.begin(key), AUTH_START_ERROR, AUTH_INVALID))
    .attemptId
}

interface PollTarget {
  readonly auth: AuthRemotePort
  readonly attemptId: string
  readonly apply: AuthEventSink
  readonly live: () => boolean
}

/** Poll one attempt until it settles or the panel closes. */
async function pollAttempt(target: PollTarget): Promise<void> {
  let cursor = 0
  while (target.live()) {
    const poll = parseAuthPoll(
      resultValue(await target.auth.poll(target.attemptId, cursor), AUTH_POLL_ERROR, AUTH_INVALID),
    )
    cursor = poll.cursor
    for (const event of poll.events) target.apply(event)
    if (poll.done) return
    await new Promise<void>((resolve) => {
      setTimeout(resolve, AUTH_POLL_MS)
    })
  }
}

/** Poll one attempt for as long as the panel is open, reporting failures as a settlement. */
function useAttemptPolling(
  auth: AuthRemotePort,
  attemptId: string | undefined,
  apply: AuthEventSink,
  onFailure: FailureSink,
): void {
  const { useEffect, useRef } = reactRuntime()
  // The callbacks are fresh each render; only the attempt identity may restart
  // the poller, or every frame would replay from cursor zero.
  const sink = useRef(apply)
  sink.current = apply
  const fail = useRef(onFailure)
  fail.current = onFailure
  useEffect(() => {
    if (attemptId === undefined) return
    let polling = true
    void pollAttempt({
      auth,
      attemptId,
      apply: (event) => {
        sink.current(event)
      },
      live: () => polling,
    }).catch((error: unknown) => {
      if (polling) fail.current(authFailure(error))
    })
    return () => {
      polling = false
    }
  }, [attemptId, auth])
}

/** Deliver one typed answer; the refusal message is ready for the panel. */
async function submitAnswer(
  auth: AuthRemotePort,
  attemptId: string,
  prompt: AuthPrompt,
  value: string,
): Promise<string | undefined> {
  const accepted = parseAuthBoolean(
    resultValue(
      await auth.answer(attemptId, prompt.promptId, value),
      AUTH_ANSWER_ERROR,
      AUTH_INVALID,
    ),
  )
  return accepted ? undefined : AUTH_ANSWER_ERROR
}

/** Load the flow list once per provider and report a failed read. */
function useFlowEntries(
  auth: AuthRemotePort,
  reload: number,
  onFailure: FailureSink,
): readonly AuthEntry[] | undefined {
  const { useEffect, useRef, useState } = reactRuntime()
  const [entries, setEntries] = useState<readonly AuthEntry[] | undefined>(undefined)
  const fail = useRef(onFailure)
  fail.current = onFailure
  useEffect(() => {
    let current = true
    void readAuthEntries(auth).then(
      (list) => {
        if (current) setEntries(list)
      },
      (error: unknown) => {
        if (!current) return
        setEntries([])
        fail.current(authFailure(error))
      },
    )
    return () => {
      current = false
    }
  }, [auth, reload])
  return entries
}

/** Copy feedback, reset after the label has been read. */
function useCopyFeedback(): {
  copy: 'copied' | 'failed' | undefined
  copyValue: (value: string) => void
} {
  const { useEffect, useState } = reactRuntime()
  const [copy, setCopy] = useState<'copied' | 'failed' | undefined>(undefined)
  useEffect(() => {
    if (copy === undefined) return
    const timer = setTimeout(() => {
      setCopy(undefined)
    }, 2000)
    return () => {
      clearTimeout(timer)
    }
  }, [copy])
  return {
    copy,
    copyValue: (value: string) => {
      void copyToClipboard(value).then(setCopy)
    },
  }
}

/** Withdraw whatever attempt is still running when the card unmounts. */
function useCancelOnUnmount(auth: AuthRemotePort, running: string | undefined): void {
  const { useEffect, useRef } = reactRuntime()
  const live = useRef<string | undefined>(undefined)
  live.current = running
  useEffect(() => {
    return () => {
      const attempt = live.current
      if (attempt !== undefined) void auth.cancel(attempt)
    }
  }, [auth])
}

interface ProviderSignInCardProps extends ProviderCardShare {
  auth: AuthRemotePort
}

/** The clickable face of one provider's stored grant and running attempt. */
function ProviderSignInCard(props: ProviderSignInCardProps): ReactNamespace.ReactNode {
  const { createElement: h, useReducer, useState } = reactRuntime()
  const [ui, dispatch] = useReducer(reduceFlow, EMPTY_FLOW)
  const [reload, setReload] = useState(0)
  const fail = (message: string): void => {
    dispatch({ type: 'failed', message })
  }
  const entries = useFlowEntries(props.auth, reload, fail)
  const entry = entries?.find((candidate) => candidate.provider === props.provider.provider)
  const { copy, copyValue } = useCopyFeedback()
  useCancelOnUnmount(props.auth, ui.status === 'running' ? ui.attemptId : undefined)

  const apply = (event: AuthEvent): void => {
    dispatch(flowAction(event))
    if (event.type === 'settled' && event.status === 'authorized') setReload((value) => value + 1)
  }
  useAttemptPolling(props.auth, ui.attemptId, apply, fail)

  const start = async (): Promise<void> => {
    if (entry === undefined || ui.busy) return
    dispatch({ type: 'open' })
    try {
      dispatch({ type: 'started', attemptId: await beginAttempt(props.auth, entry.key) })
    } catch (error) {
      fail(authFailure(error))
    }
  }

  const close = (): void => {
    if (ui.status === 'running' && ui.attemptId !== undefined) void props.auth.cancel(ui.attemptId)
    dispatch({ type: 'close' })
  }

  const submit = async (value: string): Promise<void> => {
    const { prompt, attemptId } = ui
    if (prompt === undefined || attemptId === undefined || ui.busy || value.trim() === '') return
    dispatch({ type: 'busy', busy: true })
    try {
      const refusal = await submitAnswer(props.auth, attemptId, prompt, value)
      if (refusal === undefined) {
        dispatch({ type: 'answer', value: '' })
        dispatch({ type: 'prompt-closed', promptId: prompt.promptId })
      } else fail(refusal)
    } catch (error) {
      fail(authFailure(error))
    }
  }

  const decline = async (): Promise<void> => {
    const { prompt, attemptId } = ui
    if (prompt === undefined || attemptId === undefined || ui.busy) return
    dispatch({ type: 'busy', busy: true })
    try {
      await props.auth.decline(attemptId, prompt.promptId)
      dispatch({ type: 'prompt-closed', promptId: prompt.promptId })
    } catch (error) {
      fail(authFailure(error))
    }
  }

  return h(ProviderSignInView, {
    entry,
    open: ui.open,
    status: ui.status,
    notice: ui.notice,
    prompt: ui.prompt,
    failure: ui.failure,
    answer: ui.answer,
    busy: ui.busy,
    copy,
    onStart: () => {
      void start()
    },
    onAnswer: (value: string) => {
      dispatch({ type: 'answer', value })
    },
    onSubmit: (value: string) => {
      void submit(value)
    },
    onDecline: () => {
      void decline()
    },
    onCopy: copyValue,
    onClose: close,
  })
}

/** Bind the card to one page's Remote namespace; eligibility runs before any hook. */
function createProviderSignIn(
  auth: AuthRemotePort,
): (props: ProviderCardShare) => ReactNamespace.ReactNode {
  return (props) =>
    signInEligible(props)
      ? reactRuntime().createElement(ProviderSignInCard, { ...props, auth })
      : null
}

/** Mount the attempt namespace and register the Models card extension. */
export function applyProviderSignIn(ctx: Context): void {
  ctx.inject([REMOTE_SERVICE], (owner) => {
    const remote = owner.get(REMOTE_SERVICE) as MountableRemotePort
    owner.effect(async () => {
      const unmount = await remote.$mount(AUTH_CONTRIBUTION)
      owner.inject(['slots', AUTH_REMOTE_SERVICE], (scope) => {
        const slots = scope.get('slots') as SlotsPort
        const auth = scope.get(AUTH_REMOTE_SERVICE) as AuthRemotePort
        slots.inject('settings.models.provider-card', () =>
          slots.register(
            { name: 'settings.models.provider-card', key: PI_AI_SETTINGS_NS },
            createProviderSignIn(auth),
          ),
        )
      })
      return unmount
    })
  })
}
