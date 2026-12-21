/** Shared wire envelope and strict record primitives for browser and host boundaries. */

export const CLIENT_PACKAGE = '@sagmans/dsh-provider-extra'
export const REMOTE_SERVICE = 'remote'

/** Reject extra fields instead of forwarding accidental provider state. */
export function record(
  value: unknown,
  keys: readonly string[],
  errorMessage: string,
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Reflect.ownKeys(value).some((key) => typeof key !== 'string' || !keys.includes(key))
  )
    throw new TypeError(errorMessage)
  return value as Record<string, unknown>
}

/** A successful write returns no unvalidated provider details. */
export function parseVoid(value: unknown, errorMessage: string): undefined {
  if (value !== undefined) throw new TypeError(errorMessage)
  return undefined
}

/** Typert needs only parse; importing a schema library would add browser dependencies. */
export function strict<Output>(typeSymbol: string, parse: (value: unknown) => Output) {
  return { mode: 'strict' as const, typeSymbol, create: () => ({ parse }), decode: parse }
}

/** Remote failures contain transport detail that must not become UI error text. */
export function resultValue(result: unknown, message: string, envelopeError: string): unknown {
  if (result === null || typeof result !== 'object' || !('ok' in result) || result.ok !== true)
    throw new Error(message)
  const envelope = record(result, ['ok', 'value'], envelopeError)
  return envelope.value
}
