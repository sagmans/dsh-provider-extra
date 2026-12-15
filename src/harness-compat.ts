/**
 * Cross-line harness compatibility shims shared across provider builders and credential seams.
 *
 * One compiled package serves verified 0.2.x and 0.3.x hosts simultaneously; centralizing
 * profile defaults, custom error codes, and API-key checks here keeps every version-line
 * seam in one auditable module instead of repeating constants across route builders.
 */
import { LlmError } from '@deepseek-ai/dsh-llm'
import type { ResolvedPiAiProviderProfile } from '@deepseek-ai/dsh-llm-pi-ai'

type HostFailureCode = ConstructorParameters<typeof LlmError>[1]

/** Package name reported in credential diagnostics across every route. */
const PLUGIN_PACKAGE = 'dsh-provider-extra'

/**
 * Printable ASCII without spaces: the exact transport invariant HTTP headers
 * carry verbatim and every known provider key uses, matching
 * `@deepseek-ai/dsh-credentials`'s `normalizeApiKey`.
 */
const LEGAL_API_KEY = /^[\x21-\x7E]+$/u

// The resolved profile defaults below mirror dsh-llm-pi-ai's config resolution,
// which does not export them; drift is caught by that package's own tests.
/** Default maximum idle interval while an adapter stream read is outstanding. */
const STREAM_IDLE_TIMEOUT_MS = 300_000
/** Default request-level bound on base64-encoded image payload per request. */
const MAX_REQUEST_IMAGE_BYTES = 20 * 1024 * 1024
/** Default request-level bound on retained image occurrences. */
const MAX_REQUEST_IMAGES = 50
/** Default oldest-image offload step when the occurrence bound overflows. */
const IMAGE_OFFLOAD_COUNT_QUANTUM = 10
/** Default fixed divisor of maxRequestImageBytes when allocating per-image budgets (0.3+). */
const REQUEST_IMAGE_BUDGET_COUNT = 20
/** Default total-pixel budget preserving one 2048px normalized attachment. */
const REQUEST_IMAGE_PIXEL_BUDGET = 2048 * 2048
/** Legacy 0.2.x raw encoded-byte target before inline base64 expansion. */
const REQUEST_IMAGE_MAX_BYTES = 1024 * 1024

/**
 * Provider profile accepted by both 0.3.x (`requestImageBudgetCount`, optional
 * `maxImageBytes`) and earlier 0.2.x hosts (`requestImageMaxBytes`).
 *
 * `maxImageBytes` is intentionally left omitted on default profiles so 0.3.x
 * hosts honor each model's own `inputLimits.images.resize.maxBytes` catalog cap
 * instead of clobbering it with a hardcoded fallback.
 */
export type CompatPiAiProviderProfile = ResolvedPiAiProviderProfile & {
  readonly requestImageMaxBytes: number
}

/** Shared transport and image-budget defaults spread into every constructed provider profile. */
export const DEFAULT_PROFILE_LIMITS = Object.freeze({
  streamIdleTimeoutMs: STREAM_IDLE_TIMEOUT_MS,
  maxRequestImageBytes: MAX_REQUEST_IMAGE_BYTES,
  maxRequestImages: MAX_REQUEST_IMAGES,
  imageOffloadCountQuantum: IMAGE_OFFLOAD_COUNT_QUANTUM,
  requestImageBudgetCount: REQUEST_IMAGE_BUDGET_COUNT,
  requestImagePixelBudget: REQUEST_IMAGE_PIXEL_BUDGET,
  requestImageMaxBytes: REQUEST_IMAGE_MAX_BYTES,
})

/**
 * Raise a failure whose code belongs to this plugin, not to the harness list.
 *
 * Harness 0.2.2-rc.5 narrows the constructor to its built-in codes, while the
 * runtime still accepts any non-empty string and older verified releases have no
 * re-raise helper. The plugin's own codes are a documented contract that callers
 * and tests match on, so the type is widened here once instead of renaming them.
 */
export function pluginLlmError(message: string, code: string): LlmError {
  return new LlmError(message, code as HostFailureCode)
}

/**
 * Validate a supplied API key before placing it in an HTTP header.
 *
 * Harness 0.3.0-rc.2 removed `assertUsableApiKey` from `@deepseek-ai/dsh-llm`
 * and moved key normalization to `@deepseek-ai/dsh-credentials`, which earlier
 * verified releases (`0.2.1` / `0.2.2`) do not export. Keeping the check here
 * preserves identical `INVALID_CREDENTIAL` diagnostics across all verified lines.
 */
export function assertUsableApiKey(raw: string, ref: string): string {
  const value = raw.trim()
  if (value.length === 0) {
    throw new LlmError(
      `${PLUGIN_PACKAGE}: the API key resolved from ${ref} is blank; set ${ref} to the raw key (the web Models page writes it) or export it in the launching environment`,
      'INVALID_CREDENTIAL',
    )
  }
  if (!LEGAL_API_KEY.test(value)) {
    throw new LlmError(
      `${PLUGIN_PACKAGE}: the API key resolved from ${ref} contains characters no HTTP header can carry; set ${ref} to the raw key alone (the web Models page writes it)`,
      'INVALID_CREDENTIAL',
    )
  }
  return value
}
