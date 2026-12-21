/** Shared service-tier wire contract and codecs used by both Host and browser. */

import { CLIENT_PACKAGE, parseVoid, record, strict } from './wire.ts'

export const TIER_PACKAGE = CLIENT_PACKAGE
export const TIER_NAMESPACE = 'providerExtraTiers'
export const TIER_DEFAULT = ''
export const TIER_SAVE_ERROR =
  'Could not confirm service tier; check writable shared storage, then reopen /service-tier before retrying'
export const INVALID_TIER_WIRE = 'Invalid service tier data'

const TIER_IDS = ['auto', 'default', 'priority'] as const

/** Wire choices preserve the provider owner's capability decision. */
export interface TierChoice {
  id: string
  name: string
  description: string
}

/** Omitted current means provider policy, not an explicit Standard override. */
export interface TierView {
  choices: readonly TierChoice[]
  current?: string
}

/** Empty route identities cannot name a provider-owned capability. */
export function parseTierIdentity(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new TypeError(INVALID_TIER_WIRE)
  return value
}

/** Only explicitly supported billing policies may cross this boundary. */
export function parseTier(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !TIER_IDS.some((id) => id === value))
    throw new TypeError(INVALID_TIER_WIRE)
  return value
}

/** Both gateway output and browser input require a complete, consistent view. */
export function parseTierView(value: unknown): TierView {
  const input = record(value, ['choices', 'current'], INVALID_TIER_WIRE)
  if (!Array.isArray(input.choices)) throw new TypeError(INVALID_TIER_WIRE)
  const choices = input.choices.map((entry) => {
    const choice = record(entry, ['id', 'name', 'description'], INVALID_TIER_WIRE)
    const id = parseTier(choice.id)
    if (id === undefined) throw new TypeError(INVALID_TIER_WIRE)
    return {
      id,
      name: parseTierIdentity(choice.name),
      description: parseTierIdentity(choice.description),
    }
  })
  const ids = new Set(choices.map((choice) => choice.id))
  if (ids.size !== choices.length) throw new TypeError(INVALID_TIER_WIRE)
  const current = parseTier(input.current)
  if (current !== undefined && !ids.has(current)) throw new TypeError(INVALID_TIER_WIRE)
  return { choices, ...(current === undefined ? {} : { current }) }
}

/** A tier write returns nothing beyond validated completion. */
export function parseTierVoid(value: unknown): undefined {
  return parseVoid(value, INVALID_TIER_WIRE)
}

const IDENTITY_CODEC = strict(`${TIER_PACKAGE}.TierIdentity`, parseTierIdentity)
const TIER_CODEC = strict(`${TIER_PACKAGE}.TierSelection`, parseTier)
const VIEW_CODEC = strict(`${TIER_PACKAGE}.TierView`, parseTierView)
const VOID_CODEC = strict('void', parseTierVoid)
const ROUTE_PARAMETERS = [
  { name: 'provider', wire: 'provider', source: 'json', codec: IDENTITY_CODEC },
  { name: 'model', wire: 'model', source: 'json', codec: IDENTITY_CODEC },
] as const

/** Explicit descriptors avoid a generator or a multi-module browser bundler. */
export const TIER_CONTRIBUTION = {
  package: TIER_PACKAGE,
  descriptors: [
    {
      id: `${TIER_NAMESPACE}/describe`,
      service: TIER_NAMESPACE,
      namespace: TIER_NAMESPACE,
      method: 'describe',
      invocation: { kind: 'direct' },
      parameters: ROUTE_PARAMETERS,
      cancellation: { parameter: 'signal' },
      result: VIEW_CODEC,
    },
    {
      id: `${TIER_NAMESPACE}/select`,
      service: TIER_NAMESPACE,
      namespace: TIER_NAMESPACE,
      method: 'select',
      invocation: { kind: 'direct' },
      parameters: [
        ...ROUTE_PARAMETERS,
        { name: 'tier', wire: 'tier', source: 'json', acceptsUndefined: true, codec: TIER_CODEC },
      ],
      cancellation: { parameter: 'signal' },
      result: VOID_CODEC,
    },
  ],
} as const
