/** Catalog declaration validation primitives, metadata constraints, and immutable containers. */

const ERROR_PREFIX = 'dsh-provider-extra: catalog '
const COST_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite']
const COMPLETIONS_API = 'openai-completions'
const RESPONSES_APIS = ['openai-responses', 'azure-openai-responses', 'openai-codex-responses']
const ANTHROPIC_API = 'anthropic-messages'
const COMPLETIONS_FLAGS = [
  'supportsStore',
  'supportsDeveloperRole',
  'supportsReasoningEffort',
  'supportsUsageInStreaming',
  'supportsFinishReason',
  'requiresToolResultName',
  'requiresAssistantAfterToolResult',
  'requiresThinkingAsText',
  'requiresReasoningContentOnAssistantMessages',
  'zaiToolStream',
  'supportsThinkingTokenBudget',
  'supportsOpenAIGrammarTools',
  'supportsStrictMode',
  'sendSessionAffinityHeaders',
  'supportsLongCacheRetention',
]
const RESPONSES_FLAGS = [
  'supportsDeveloperRole',
  'supportsLongCacheRetention',
  'supportsStrictMode',
  'supportsOpenAIGrammarTools',
  'supportsAdditionalTools',
  'supportsToolSearch',
  'supportsExplicitPromptCacheMode',
  'supportsMaxOutputTokens',
]
const ANTHROPIC_FLAGS = [
  'supportsEagerToolInputStreaming',
  'supportsLongCacheRetention',
  'sendSessionAffinityHeaders',
  'supportsCacheControlOnTools',
  'supportsTemperature',
  'forceAdaptiveThinking',
  'allowEmptySignature',
  'supportsStrictTools',
  'supportsMidConvoEffort',
  'supportsToolReferences',
]
const COMPAT_ENUMS: Record<string, readonly string[]> = {
  maxTokensField: ['max_completion_tokens', 'max_tokens'],
  thinkingFormat: [
    'openai',
    'openrouter',
    'deepseek',
    'together',
    'baseten',
    'zai',
    'qwen',
    'chat-template',
    'qwen-chat-template',
    'string-thinking',
    'ant-ling',
  ],
  thinkingTokenBudgetField: ['thinking_token_budget', 'thinking_budget', 'thinking_budget_tokens'],
  cacheControlFormat: ['anthropic'],
  deferredToolsMode: ['kimi'],
  sessionAffinityFormat: ['openai', 'openai-nosession', 'openrouter'],
}

/** @internal Consistent paths make invalid declarations repairable before publication. */
export function catalogError(path: string, reason: string): never {
  throw new Error(`${ERROR_PREFIX + path}: ${reason}`)
}

/** @internal Unknown fields must fail rather than look applied. */
export function catalogRecord(
  value: unknown,
  fields: readonly string[] | undefined,
  path: string,
): Record<string, unknown> {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(value))
  )
    catalogError(path, 'expected an object')
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string' || (fields && !fields.includes(key)))
      catalogError(path, `unknown field ${String(key)}`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    // A proxy can list a key it then refuses to describe; that is not a plain value either.
    if (descriptor === undefined || !('value' in descriptor))
      catalogError(path, 'accessors are not configuration values')
  }
  return value as Record<string, unknown>
}

/** @internal IDs and labels cannot hide accidental whitespace or control characters. */
export function catalogString(value: unknown, path: string): asserts value is string {
  if (
    typeof value !== 'string' ||
    !value.trim() ||
    value !== value.trim() ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point of this validation.
    /[\u0000-\u001f\u007f]/u.test(value)
  ) {
    catalogError(
      path,
      'expected a nonempty string without surrounding whitespace or control characters',
    )
  }
}

/** @internal Deep freezing protects old snapshots from callers retaining nested references. */
export function freezeCatalogValue<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const member of Object.values(value)) freezeCatalogValue(member)
    Object.freeze(value)
  }
  return value
}

/** @internal A frozen Map still permits set(); a facade keeps its mutable storage private. */
export function catalogMap<K, V>(entries: Iterable<readonly [K, V]>): ReadonlyMap<K, V> {
  const map = new Map(entries)
  const view: ReadonlyMap<K, V> = Object.freeze({
    size: map.size,
    get: (key: K) => map.get(key),
    has: (key: K) => map.has(key),
    keys: () => map.keys(),
    values: () => map.values(),
    entries: () => map.entries(),
    [Symbol.iterator]: () => map[Symbol.iterator](),
    forEach: (callback: (value: V, key: K, map: ReadonlyMap<K, V>) => void, thisArg?: unknown) => {
      map.forEach((value, key) => {
        callback.call(thisArg, value, key, view)
      })
    },
  })
  return view
}

/** Validate finite nonnegative metrics or positive safe-integer token bounds. */
export function catalogNumber(value: unknown, path: string, positive = false): void {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < 0 ||
    (positive && (!Number.isSafeInteger(value) || value === 0))
  ) {
    catalogError(
      path,
      positive ? 'expected a positive safe integer' : 'expected a finite nonnegative number',
    )
  }
}

/** Validate a non-duplicating array of trimmed catalog identifiers. */
export function catalogStrings(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) catalogError(path, 'expected an array')
  for (const item of value) catalogString(item, path)
  if (new Set(value).size !== value.length) catalogError(path, 'duplicate entry')
  return value
}

/** Validate static HTTP header overrides using Web Fetch header grammar. */
export function validateHeaders(value: unknown, path: string): void {
  for (const [key, member] of Object.entries(catalogRecord(value, undefined, path))) {
    if (typeof member !== 'string') catalogError(path, 'header values must be strings')
    try {
      new Headers({ [key]: member })
    } catch {
      catalogError(path, 'invalid HTTP header')
    }
  }
}

function validateCost(value: unknown, path: string, tier = false): void {
  const fields = [...COST_FIELDS, ...(tier ? ['inputTokensAbove'] : ['tiers'])]
  const data = catalogRecord(value, fields, path)
  for (const key of COST_FIELDS) catalogNumber(data[key], `${path}.${key}`)
  if (tier) catalogNumber(data.inputTokensAbove, `${path}.inputTokensAbove`)
  else if ('tiers' in data) {
    if (!Array.isArray(data.tiers)) catalogError(path, 'tiers must be an array')
    for (const entry of data.tiers) validateCost(entry, `${path}.tiers`, true)
  }
}

/** Only metadata the managed protocols can honor belongs in configuration. */
function validateCompat(value: unknown, api: string, path: string): void {
  const flags =
    api === COMPLETIONS_API
      ? COMPLETIONS_FLAGS
      : RESPONSES_APIS.includes(api)
        ? RESPONSES_FLAGS
        : api === ANTHROPIC_API
          ? ANTHROPIC_FLAGS
          : []
  const enums =
    api === COMPLETIONS_API
      ? Object.keys(COMPAT_ENUMS)
      : RESPONSES_APIS.includes(api)
        ? ['sessionAffinityFormat']
        : []
  const data = catalogRecord(value, [...flags, ...enums], path)
  for (const [key, member] of Object.entries(data)) {
    if (flags.includes(key)) {
      if (typeof member !== 'boolean') catalogError(path, `${key} must be boolean`)
    } else if (!COMPAT_ENUMS[key]?.includes(member as string)) catalogError(path, `invalid ${key}`)
  }
}

function validateInputModalities(value: unknown, path: string): void {
  const modes = catalogStrings(value, path)
  if (!modes.length || modes.some((mode) => !['text', 'image'].includes(mode)))
    catalogError(path, 'invalid input modalities')
}

function validateThinkingLevelMap(
  value: unknown,
  thinkingLevels: readonly string[],
  path: string,
): void {
  for (const level of Object.values(catalogRecord(value, thinkingLevels, path))) {
    if (level !== null) catalogString(level, path)
  }
}

type MetadataValidator = (
  member: unknown,
  data: Record<string, unknown>,
  api: string | undefined,
  thinkingLevels: readonly string[],
  path: string,
) => void

const METADATA_VALIDATORS: Record<string, MetadataValidator> = {
  api: (member, _data, _api, _levels, path) => catalogString(member, `${path}.api`),
  reasoning: (member, _data, _api, _levels, path) => {
    if (typeof member !== 'boolean') catalogError(path, 'reasoning must be boolean')
  },
  input: (member, _data, _api, _levels, path) => validateInputModalities(member, `${path}.input`),
  cost: (member, _data, _api, _levels, path) => validateCost(member, `${path}.cost`),
  contextWindow: (member, _data, _api, _levels, path) =>
    catalogNumber(member, `${path}.contextWindow`, true),
  maxTokens: (member, _data, _api, _levels, path) =>
    catalogNumber(member, `${path}.maxTokens`, true),
  thinkingLevelMap: (member, _data, _api, levels, path) =>
    validateThinkingLevelMap(member, levels, path),
  headers: (member, _data, _api, _levels, path) => validateHeaders(member, `${path}.headers`),
  compat: (member, data, api, _levels, path) =>
    validateCompat(member, (data.api as string) ?? api ?? '', `${path}.compat`),
}

/** Validate model-level metadata overrides before merging with template facts. */
export function validateMetadata(
  value: unknown,
  api: string | undefined,
  thinkingLevels: readonly string[],
  path: string,
): void {
  const data = catalogRecord(value, Object.keys(METADATA_VALIDATORS), path)
  for (const [key, member] of Object.entries(data))
    METADATA_VALIDATORS[key](member, data, api, thinkingLevels, path)
}
