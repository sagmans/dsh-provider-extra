/** Shared sign-in wire contract and codecs used by both Host and browser. */

import { CLIENT_PACKAGE, parseVoid, record, strict } from './wire.ts'

/** Sign-in transport lives beside the tier namespace; both are Web-only surfaces. */
export const AUTH_NAMESPACE = 'providerExtraAuth'
/** Its own contribution identity: the tier face already claims the package's `host` face. */
export const AUTH_PACKAGE = `${CLIENT_PACKAGE}/sign-in`
export const AUTH_INVALID = 'Invalid sign-in data'
export const AUTH_ANSWER_MAX = 8_192

/** One registered flow a provider card can drive; `provider` is the record's id. */
export interface AuthEntry {
  key: string
  provider: string
  label: string
  stored: boolean
  inFlight: boolean
}

/** Instructions one attempt wants the human to see; no secret crosses here. */
export interface AuthNotice {
  message: string
  url?: string
  code?: string
}

/** One selectable answer a flow offers. */
export interface AuthPromptOption {
  id: string
  label: string
  description?: string
}

/** A question the flow is waiting on; `select` answers with an option id. */
export interface AuthPrompt {
  promptId: string
  kind: 'text' | 'secret' | 'select'
  message: string
  placeholder?: string
  options?: readonly AuthPromptOption[]
}

/** One frame of one attempt, replayed in order from the first step. */
export type AuthEvent =
  | { type: 'notice'; notice: AuthNotice }
  | { type: 'prompt'; prompt: AuthPrompt }
  | { type: 'prompt-closed'; promptId: string }
  | { type: 'settled'; status: 'authorized' | 'cancelled' | 'failed'; message?: string }

/** One poll: frames after the caller's cursor, and whether the attempt ended. */
export interface AuthPoll {
  cursor: number
  events: readonly AuthEvent[]
  done: boolean
}

/** The handle returned once an attempt starts. */
export interface AuthStart {
  attemptId: string
}

/** Empty or non-text values cannot address an attempt, prompt, or flow. */
export function parseAuthText(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) throw new TypeError(AUTH_INVALID)
  return value
}

/** Cursors are non-negative frame counts; a fractional or negative one is a bug, not a resume point. */
function parseAuthCursor(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new TypeError(AUTH_INVALID)
  return value
}

/** Booleans cross as booleans; a JSON 0/1 would hide a version skew. */
export function parseAuthBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new TypeError(AUTH_INVALID)
  return value
}

/** One notice, with only the fields its frame declares. */
function parseAuthNotice(value: unknown): AuthNotice {
  const input = record(value, ['message', 'url', 'code'], AUTH_INVALID)
  return {
    message: parseAuthText(input.message),
    ...(input.url === undefined ? {} : { url: parseAuthText(input.url) }),
    ...(input.code === undefined ? {} : { code: parseAuthText(input.code) }),
  }
}

/** One option; the description is display-only context. */
function parseAuthOption(value: unknown): AuthPromptOption {
  const input = record(value, ['id', 'label', 'description'], AUTH_INVALID)
  return {
    id: parseAuthText(input.id),
    label: parseAuthText(input.label),
    ...(input.description === undefined ? {} : { description: parseAuthText(input.description) }),
  }
}

/** One prompt; a select must carry choices and the others must not. */
function parseAuthPrompt(value: unknown): AuthPrompt {
  const input = record(
    value,
    ['promptId', 'kind', 'message', 'placeholder', 'options'],
    AUTH_INVALID,
  )
  const kind = input.kind
  if (kind !== 'text' && kind !== 'secret' && kind !== 'select') throw new TypeError(AUTH_INVALID)
  const base: AuthPrompt = {
    promptId: parseAuthText(input.promptId),
    kind,
    message: parseAuthText(input.message),
    ...(input.placeholder === undefined ? {} : { placeholder: parseAuthText(input.placeholder) }),
  }
  if (kind !== 'select') {
    if (input.options !== undefined) throw new TypeError(AUTH_INVALID)
    return base
  }
  if (!Array.isArray(input.options) || input.options.length === 0) throw new TypeError(AUTH_INVALID)
  return { ...base, options: input.options.map(parseAuthOption) }
}

/** One frame; the tag decides which members must be present. */
function parseAuthEvent(value: unknown): AuthEvent {
  const tagged = value !== null && typeof value === 'object' && !Array.isArray(value)
  if (!tagged || !('type' in value)) throw new TypeError(AUTH_INVALID)
  switch (value.type) {
    case 'notice': {
      const input = record(value, ['type', 'notice'], AUTH_INVALID)
      return { type: 'notice', notice: parseAuthNotice(input.notice) }
    }
    case 'prompt': {
      const input = record(value, ['type', 'prompt'], AUTH_INVALID)
      return { type: 'prompt', prompt: parseAuthPrompt(input.prompt) }
    }
    case 'prompt-closed': {
      const input = record(value, ['type', 'promptId'], AUTH_INVALID)
      return { type: 'prompt-closed', promptId: parseAuthText(input.promptId) }
    }
    case 'settled': {
      const input = record(value, ['type', 'status', 'message'], AUTH_INVALID)
      const status = input.status
      if (status !== 'authorized' && status !== 'cancelled' && status !== 'failed')
        throw new TypeError(AUTH_INVALID)
      return {
        type: 'settled',
        status,
        ...(input.message === undefined ? {} : { message: parseAuthText(input.message) }),
      }
    }
    default:
      throw new TypeError(AUTH_INVALID)
  }
}

/** One flow list; a duplicated key would render two controls for one credential. */
export function parseAuthEntries(value: unknown): readonly AuthEntry[] {
  if (!Array.isArray(value)) throw new TypeError(AUTH_INVALID)
  const entries = value.map((item) => {
    const input = record(item, ['key', 'provider', 'label', 'stored', 'inFlight'], AUTH_INVALID)
    return {
      key: parseAuthText(input.key),
      provider: parseAuthText(input.provider),
      label: parseAuthText(input.label),
      stored: parseAuthBoolean(input.stored),
      inFlight: parseAuthBoolean(input.inFlight),
    }
  })
  if (new Set(entries.map((entry) => entry.key)).size !== entries.length)
    throw new TypeError(AUTH_INVALID)
  return entries
}

/** One start result. */
export function parseAuthStart(value: unknown): AuthStart {
  const input = record(value, ['attemptId'], AUTH_INVALID)
  return { attemptId: parseAuthText(input.attemptId) }
}

/** One poll result; `done` without the settlement frame would strand the panel. */
export function parseAuthPoll(value: unknown): AuthPoll {
  const input = record(value, ['cursor', 'events', 'done'], AUTH_INVALID)
  if (!Array.isArray(input.events)) throw new TypeError(AUTH_INVALID)
  const events = input.events.map(parseAuthEvent)
  const done = parseAuthBoolean(input.done)
  if (done && events.at(-1)?.type !== 'settled') throw new TypeError(AUTH_INVALID)
  return { cursor: parseAuthCursor(input.cursor), events, done }
}

function parseAuthVoid(value: unknown): undefined {
  return parseVoid(value, AUTH_INVALID)
}

const AUTH_TEXT_CODEC = strict(`${AUTH_PACKAGE}.AuthText`, parseAuthText)
const AUTH_CURSOR_CODEC = strict(`${AUTH_PACKAGE}.AuthCursor`, parseAuthCursor)
const AUTH_BOOLEAN_CODEC = strict(`${AUTH_PACKAGE}.AuthBoolean`, parseAuthBoolean)
const AUTH_ENTRIES_CODEC = strict(`${AUTH_PACKAGE}.AuthEntries`, parseAuthEntries)
const AUTH_START_CODEC = strict(`${AUTH_PACKAGE}.AuthStart`, parseAuthStart)
const AUTH_POLL_CODEC = strict(`${AUTH_PACKAGE}.AuthPoll`, parseAuthPoll)
const AUTH_VOID_CODEC = strict('void', parseAuthVoid)

/** The attempt transport is poll-based so the Host needs no stream descriptor. */
export const AUTH_CONTRIBUTION = {
  package: AUTH_PACKAGE,
  descriptors: [
    {
      id: `${AUTH_NAMESPACE}/list`,
      service: AUTH_NAMESPACE,
      namespace: AUTH_NAMESPACE,
      method: 'list',
      invocation: { kind: 'direct' },
      parameters: [],
      result: AUTH_ENTRIES_CODEC,
    },
    {
      id: `${AUTH_NAMESPACE}/begin`,
      service: AUTH_NAMESPACE,
      namespace: AUTH_NAMESPACE,
      method: 'begin',
      invocation: { kind: 'direct' },
      parameters: [{ name: 'key', wire: 'key', source: 'json', codec: AUTH_TEXT_CODEC }],
      result: AUTH_START_CODEC,
    },
    {
      id: `${AUTH_NAMESPACE}/poll`,
      service: AUTH_NAMESPACE,
      namespace: AUTH_NAMESPACE,
      method: 'poll',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'attemptId', wire: 'attemptId', source: 'json', codec: AUTH_TEXT_CODEC },
        { name: 'cursor', wire: 'cursor', source: 'json', codec: AUTH_CURSOR_CODEC },
      ],
      result: AUTH_POLL_CODEC,
    },
    {
      id: `${AUTH_NAMESPACE}/answer`,
      service: AUTH_NAMESPACE,
      namespace: AUTH_NAMESPACE,
      method: 'answer',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'attemptId', wire: 'attemptId', source: 'json', codec: AUTH_TEXT_CODEC },
        { name: 'promptId', wire: 'promptId', source: 'json', codec: AUTH_TEXT_CODEC },
        { name: 'value', wire: 'value', source: 'json', codec: AUTH_TEXT_CODEC },
      ],
      result: AUTH_BOOLEAN_CODEC,
    },
    {
      id: `${AUTH_NAMESPACE}/decline`,
      service: AUTH_NAMESPACE,
      namespace: AUTH_NAMESPACE,
      method: 'decline',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'attemptId', wire: 'attemptId', source: 'json', codec: AUTH_TEXT_CODEC },
        { name: 'promptId', wire: 'promptId', source: 'json', codec: AUTH_TEXT_CODEC },
      ],
      result: AUTH_BOOLEAN_CODEC,
    },
    {
      id: `${AUTH_NAMESPACE}/cancel`,
      service: AUTH_NAMESPACE,
      namespace: AUTH_NAMESPACE,
      method: 'cancel',
      invocation: { kind: 'direct' },
      parameters: [
        { name: 'attemptId', wire: 'attemptId', source: 'json', codec: AUTH_TEXT_CODEC },
      ],
      result: AUTH_VOID_CODEC,
    },
  ],
} as const
