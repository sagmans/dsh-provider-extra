/** Pure React views and state transitions for the provider sign-in panel. */

import type * as ReactNamespace from 'react'
import {
  AUTH_ANSWER_MAX,
  type AuthEntry,
  type AuthEvent,
  type AuthNotice,
  type AuthPrompt,
} from './auth-contract.ts'

const AUTH_COPY_FAILED = 'Copy failed'

/** The browser loader hands `require` to this factory; the Host imports only wire contracts. */
declare const require: (id: string) => unknown

/** Resolve React only when the browser half runs; the Host bundle has no React. */
export function reactRuntime(): typeof ReactNamespace {
  return require('react') as typeof ReactNamespace
}

const AUTH_STYLES = {
  wrap: { display: 'flex', flexDirection: 'column', gap: '8px', marginTop: '8px' },
  row: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' },
  button: {
    alignSelf: 'flex-start',
    border: '1px solid var(--dsh-border, #555)',
    borderRadius: '6px',
    background: 'transparent',
    color: 'inherit',
    cursor: 'pointer',
    font: 'inherit',
    padding: '4px 12px',
  },
  primary: {
    alignSelf: 'flex-start',
    border: '1px solid transparent',
    borderRadius: '6px',
    background: 'var(--dsh-accent, #3b82f6)',
    color: 'var(--dsh-accent-foreground, #ffffff)',
    cursor: 'pointer',
    font: 'inherit',
    padding: '4px 12px',
  },
  hint: { opacity: 0.7, fontSize: '0.9em' },
  notice: { margin: 0 },
  error: { color: '#e5484d', margin: 0 },
  field: { display: 'flex', flexDirection: 'column', gap: '6px' },
  input: {
    border: '1px solid currentColor',
    borderRadius: '6px',
    background: 'transparent',
    color: 'inherit',
    font: 'inherit',
    padding: '4px 8px',
    width: '100%',
  },
  link: { color: 'inherit', textDecoration: 'underline', cursor: 'pointer' },
} satisfies Record<string, ReactNamespace.CSSProperties>

interface SignInNoticeProps {
  notice: AuthNotice
  copy: 'copied' | 'failed' | undefined
  onCopy: (value: string) => void
}

/** One notice, with only the actions its own fields warrant. */
function SignInNotice(props: SignInNoticeProps): ReactNamespace.ReactNode {
  const { createElement: h } = reactRuntime()
  const { notice } = props
  return h('div', { style: AUTH_STYLES.field }, [
    h('p', { key: 'message', style: AUTH_STYLES.notice }, notice.message),
    notice.url === undefined
      ? null
      : h('div', { key: 'url', style: AUTH_STYLES.row }, [
          h(
            'a',
            {
              key: 'open',
              href: notice.url,
              target: '_blank',
              rel: 'noreferrer noopener',
              style: AUTH_STYLES.link,
            },
            'Open sign-in page',
          ),
          h(
            'button',
            {
              key: 'copy',
              type: 'button',
              style: AUTH_STYLES.button,
              onClick: () => {
                props.onCopy(notice.url ?? '')
              },
            },
            props.copy === 'copied'
              ? 'Copied'
              : props.copy === 'failed'
                ? AUTH_COPY_FAILED
                : 'Copy link',
          ),
        ]),
    notice.code === undefined
      ? null
      : h('p', { key: 'code', style: AUTH_STYLES.notice }, `Verification code: ${notice.code}`),
  ])
}

interface SignInPromptProps {
  prompt: AuthPrompt
  answer: string
  busy: boolean
  onAnswer: (value: string) => void
  onSubmit: (value: string) => void
  onDecline: () => void
}

/** One question: choices are buttons, typed answers are an input. */
function SignInPrompt(props: SignInPromptProps): ReactNamespace.ReactNode {
  const { createElement: h } = reactRuntime()
  const { prompt, busy } = props
  const choices =
    prompt.kind === 'select'
      ? h(
          'div',
          { key: 'options', style: AUTH_STYLES.row },
          (prompt.options ?? []).map((option) =>
            h(
              'button',
              {
                key: option.id,
                type: 'button',
                disabled: busy,
                style: AUTH_STYLES.button,
                onClick: () => {
                  props.onSubmit(option.id)
                },
              },
              option.label,
            ),
          ),
        )
      : h('div', { key: 'typed', style: AUTH_STYLES.field }, [
          h('input', {
            key: 'input',
            type: prompt.kind === 'secret' ? 'password' : 'text',
            value: props.answer,
            maxLength: AUTH_ANSWER_MAX,
            placeholder: prompt.placeholder ?? '',
            'aria-label': prompt.message,
            disabled: busy,
            style: AUTH_STYLES.input,
            onChange: (event: { target: { value: string } }) => {
              props.onAnswer(event.target.value)
            },
            onKeyDown: (event: { key: string }) => {
              if (event.key === 'Enter') props.onSubmit(props.answer)
            },
          }),
          h('div', { key: 'actions', style: AUTH_STYLES.row }, [
            h(
              'button',
              {
                key: 'continue',
                type: 'button',
                disabled: busy || props.answer.trim() === '',
                style: AUTH_STYLES.primary,
                onClick: () => {
                  props.onSubmit(props.answer)
                },
              },
              'Continue',
            ),
            h(
              'button',
              {
                key: 'decline',
                type: 'button',
                disabled: busy,
                style: AUTH_STYLES.button,
                onClick: props.onDecline,
              },
              'Decline',
            ),
          ]),
        ])
  return h('div', { style: AUTH_STYLES.field }, [
    h('p', { key: 'message', style: AUTH_STYLES.notice }, prompt.message),
    choices,
  ])
}

interface SignInPanelProps {
  notice?: AuthNotice
  prompt?: AuthPrompt
  status?: 'running' | 'authorized' | 'cancelled' | 'failed'
  failure?: string
  answer: string
  busy: boolean
  copy: 'copied' | 'failed' | undefined
  onAnswer: (value: string) => void
  onSubmit: (value: string) => void
  onDecline: () => void
  onCopy: (value: string) => void
  onClose: () => void
}

/** The opened panel: instructions, the current question, and the exit. */
function SignInPanel(props: SignInPanelProps): ReactNamespace.ReactNode {
  const { createElement: h } = reactRuntime()
  const running = props.status === 'running'
  const outcome =
    props.status === 'authorized'
      ? h('p', { key: 'ok', style: AUTH_STYLES.notice }, 'Signed in. No API key was stored.')
      : props.status === 'cancelled'
        ? h('p', { key: 'cancelled', style: AUTH_STYLES.notice }, 'Sign-in was cancelled.')
        : null
  return h('div', { style: AUTH_STYLES.field }, [
    props.failure === undefined
      ? null
      : h('p', { key: 'failure', style: AUTH_STYLES.error }, props.failure),
    props.notice === undefined
      ? null
      : h(SignInNotice, {
          key: 'notice',
          notice: props.notice,
          copy: props.copy,
          onCopy: props.onCopy,
        }),
    props.prompt === undefined
      ? null
      : h(SignInPrompt, {
          key: 'prompt',
          prompt: props.prompt,
          answer: props.answer,
          busy: props.busy,
          onAnswer: props.onAnswer,
          onSubmit: props.onSubmit,
          onDecline: props.onDecline,
        }),
    running
      ? h('p', { key: 'waiting', style: AUTH_STYLES.hint }, 'Waiting for the provider…')
      : null,
    outcome,
    h(
      'button',
      { key: 'close', type: 'button', style: AUTH_STYLES.button, onClick: props.onClose },
      running ? 'Cancel' : 'Close',
    ),
  ])
}

/** Everything the view needs, bound to the callbacks the card owns. */
export interface ProviderSignInViewProps {
  entry?: AuthEntry
  open: boolean
  status?: 'running' | 'authorized' | 'cancelled' | 'failed'
  notice?: AuthNotice
  prompt?: AuthPrompt
  failure?: string
  answer: string
  busy: boolean
  copy: 'copied' | 'failed' | undefined
  onStart: () => void
  onAnswer: (value: string) => void
  onSubmit: (value: string) => void
  onDecline: () => void
  onCopy: (value: string) => void
  onClose: () => void
}

/** The card: a stored-grant summary and the panel an open attempt shows. */
export function ProviderSignInView(props: ProviderSignInViewProps): ReactNamespace.ReactNode {
  const { createElement: h } = reactRuntime()
  const stored = props.entry?.stored === true
  const state =
    props.entry === undefined
      ? (props.failure ?? 'No sign-in flow is registered for this provider')
      : stored
        ? 'Signed in'
        : 'Sign in with the provider account'
  return h('div', { style: AUTH_STYLES.wrap }, [
    h('div', { key: 'head', style: AUTH_STYLES.row }, [
      h(
        'button',
        {
          key: 'button',
          type: 'button',
          disabled: props.entry === undefined || props.busy || props.status === 'running',
          onClick: props.onStart,
          style: stored ? AUTH_STYLES.button : AUTH_STYLES.primary,
        },
        props.entry === undefined ? 'Sign-in unavailable' : stored ? 'Sign in again' : 'Sign in',
      ),
      h('span', { key: 'state', style: AUTH_STYLES.hint }, state),
    ]),
    props.open
      ? h(SignInPanel, {
          key: 'panel',
          notice: props.notice,
          prompt: props.prompt,
          status: props.status,
          failure: props.failure,
          answer: props.answer,
          busy: props.busy,
          copy: props.copy,
          onAnswer: props.onAnswer,
          onSubmit: props.onSubmit,
          onDecline: props.onDecline,
          onCopy: props.onCopy,
          onClose: props.onClose,
        })
      : null,
  ])
}

/** The attempt UI one card owns; one panel at a time. */
export interface FlowUi {
  open: boolean
  attemptId?: string
  status?: 'running' | 'authorized' | 'cancelled' | 'failed'
  notice?: AuthNotice
  prompt?: AuthPrompt
  answer: string
  failure?: string
  busy: boolean
}

export const EMPTY_FLOW: FlowUi = { open: false, answer: '', busy: false }

/** Every transition the panel can make. */
export type FlowAction =
  | { type: 'open' }
  | { type: 'busy'; busy: boolean }
  | { type: 'started'; attemptId: string }
  | { type: 'failed'; message: string }
  | { type: 'notice'; notice: AuthNotice }
  | { type: 'prompt'; prompt: AuthPrompt }
  | { type: 'prompt-closed'; promptId: string }
  | { type: 'answer'; value: string }
  | { type: 'settled'; status: 'authorized' | 'cancelled' | 'failed'; message?: string }
  | { type: 'close' }

const FLOW_HANDLERS: {
  [K in FlowAction['type']]: (state: FlowUi, action: Extract<FlowAction, { type: K }>) => FlowUi
} = {
  open: () => ({ ...EMPTY_FLOW, open: true, busy: true, status: 'running' }),
  busy: (state, action) => ({ ...state, busy: action.busy }),
  started: (state, action) => ({ ...state, busy: false, attemptId: action.attemptId }),
  failed: (state, action) => ({ ...state, busy: false, status: 'failed', failure: action.message }),
  notice: (state, action) => ({ ...state, notice: action.notice }),
  prompt: (state, action) => ({ ...state, prompt: action.prompt, answer: '' }),
  'prompt-closed': (state, action) =>
    state.prompt?.promptId === action.promptId ? { ...state, prompt: undefined } : state,
  answer: (state, action) => ({ ...state, answer: action.value }),
  settled: (state, action) => ({
    ...state,
    prompt: undefined,
    status: action.status,
    ...(action.status === 'failed' ? { failure: action.message ?? 'Sign-in failed.' } : {}),
  }),
  close: () => EMPTY_FLOW,
}

/** Keep one attempt's visible state in one place, so no handler clears it halfway. */
export function reduceFlow(state: FlowUi, action: FlowAction): FlowUi {
  const handler = FLOW_HANDLERS[action.type] as (state: FlowUi, action: FlowAction) => FlowUi
  return handler(state, action)
}

/** Map one polled frame onto its transition. */
export function flowAction(event: AuthEvent): FlowAction {
  if (event.type === 'notice') return { type: 'notice', notice: event.notice }
  if (event.type === 'prompt') return { type: 'prompt', prompt: event.prompt }
  if (event.type === 'prompt-closed') return { type: 'prompt-closed', promptId: event.promptId }
  return {
    type: 'settled',
    status: event.status,
    ...(event.message === undefined ? {} : { message: event.message }),
  }
}
