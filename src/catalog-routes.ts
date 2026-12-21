/** A route borrows an installed backend's protocol or declares its own; either way it owns its model facts. */
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import type { Api, ApiKeyAuth, Model, Provider, StreamOptions } from '@earendil-works/pi-ai'
import { createProvider } from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import type { CatalogProvider } from './catalog.ts'
import { PROTOCOL_STREAMS } from './catalog-protocols.ts'
import {
  catalogError,
  catalogMap,
  catalogNumber,
  catalogRecord,
  catalogString,
  catalogStrings,
  freezeCatalogValue,
  validateHeaders,
  validateMetadata,
} from './catalog-validation.ts'
import { type CompatPiAiProviderProfile, DEFAULT_PROFILE_LIMITS } from './harness-compat.ts'

const ERROR_PREFIX = 'dsh-provider-extra: catalog '
const ROUTE_FIELDS = [
  'id',
  'name',
  'source',
  'api',
  'auth',
  'models',
  'filter',
  'baseURL',
  'headers',
  'transport',
  'fallbackSessionId',
]
const MODEL_FIELDS = ['id', 'name', 'aliases', 'template', 'metadata', 'defaultMaxTokens']
const REQUIRED_METADATA = ['api', 'reasoning', 'input', 'cost', 'contextWindow', 'maxTokens']
export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
const TRANSPORTS = ['sse', 'websocket', 'websocket-cached', 'auto']
const GO_SOURCE = 'opencode-go'
const CODEX_SOURCE = 'openai-codex'
const SESSION_HEADER = 'x-opencode-session'
const HTTP_PROTOCOLS = ['http:', 'https:']
const FILTER_NEEDS_SOURCE = 'filter expands the catalog of an installed source'
const PROTOCOL_REQUIRED = 'a route with no installed source must declare its protocol'

/** Provider auth contains functions, so structuredClone cannot detach its declaration. */
function detachedAuth<T>(value: T): T {
  if (Array.isArray(value)) return value.map(detachedAuth) as T
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, member]) => [key, detachedAuth(member)]),
    ) as T
  }
  return value
}

/** Case-insensitive merging prevents stale static session headers from competing with live identity. */
function routeOptions<T extends StreamOptions>(
  options: T | undefined,
  config: CatalogProvider,
): T | undefined {
  if (!config.headers && !config.transport && config.source !== GO_SOURCE) return options
  const headers = Object.fromEntries(
    [...Object.entries(config.headers ?? {}), ...Object.entries(options?.headers ?? {})].map(
      ([key, value]) => [key.toLowerCase(), value],
    ),
  )
  const sessionId = options?.sessionId ?? config.fallbackSessionId
  if (config.source === GO_SOURCE && sessionId !== undefined) headers[SESSION_HEADER] = sessionId
  return {
    ...options,
    headers,
    ...(config.transport === undefined ? {} : { transport: config.transport }),
  } as T
}

/** `*` is the only wildcard; every other character matches itself. */
function patterns(value: unknown, path: string): RegExp[] {
  const list = catalogStrings(value, path)
  if (list.length === 0) catalogError(path, 'expected at least one pattern')
  return list.map(
    (pattern) =>
      new RegExp(
        '^' +
          pattern
            .split('*')
            .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
            .join('.*') +
          '$',
      ),
  )
}

/** Expansion keeps every installed fact, so curating a catalog costs no restatement. */
function filteredModels(
  filter: unknown,
  source: Provider,
  input: CatalogProvider,
  path: string,
): Model<Api>[] {
  const data = catalogRecord(filter, ['include', 'exclude'], path)
  const include = 'include' in data ? patterns(data.include, `${path}.include`) : undefined
  const exclude = 'exclude' in data ? patterns(data.exclude, `${path}.exclude`) : undefined
  if (include === undefined && exclude === undefined)
    catalogError(path, 'declare include, exclude, or both')
  return source
    .getModels()
    .filter(
      (model) =>
        (include === undefined || include.some((pattern) => pattern.test(model.id))) &&
        !(exclude ?? []).some((pattern) => pattern.test(model.id)),
    )
    .map((model) => {
      const baseUrl = input.baseURL ?? model.baseUrl ?? source.baseUrl
      if (baseUrl === undefined)
        catalogError(path, `model "${model.id}" publishes no endpoint; declare baseURL`)
      return structuredClone({ ...model, provider: input.id, baseUrl })
    })
}

/** pi-ai requires auth semantics on every provider; the harness resolves this route's key before dispatch. */
function harnessApiKeyAuth(name: string): ApiKeyAuth {
  return {
    name,
    resolve: ({ credential }) =>
      Promise.resolve({
        auth: credential?.key === undefined ? {} : { apiKey: credential.key },
        source: name,
      }),
  }
}

/** Resolve either an installed pi-ai source or an explicit protocol for custom endpoints. */
function resolveRouteSource(
  raw: Record<string, unknown>,
  path: string,
): { source: Provider | undefined; declaredApi: string | undefined } {
  // No backend list gates a profile: `source` names an installed pi-ai provider and
  // anything else is the user's own endpoint, whose protocol they declare.
  if ('source' in raw) catalogString(raw.source, `${path}.source`)
  const source =
    'source' in raw ? builtinProviders().find((provider) => provider.id === raw.source) : undefined
  if ('source' in raw && source === undefined)
    catalogError(`${path}.source`, `unknown installed provider ${raw.source}`)
  if ('api' in raw) catalogString(raw.api, `${path}.api`)
  const declaredApi = 'api' in raw ? (raw.api as string) : undefined
  if (source === undefined) {
    if (declaredApi === undefined) catalogError(`${path}.api`, PROTOCOL_REQUIRED)
    if (!(declaredApi in PROTOCOL_STREAMS))
      catalogError(
        `${path}.api`,
        'unsupported protocol ' +
          declaredApi +
          '; this build implements ' +
          Object.keys(PROTOCOL_STREAMS).join(', '),
      )
  } else if (declaredApi !== undefined)
    catalogError(`${path}.api`, 'api belongs to a route with no installed source')
  return { source, declaredApi }
}

/** Validate route authentication declarations against installed source capabilities. */
function validateRouteAuth(
  raw: Record<string, unknown>,
  source: Provider | undefined,
  path: string,
): void {
  if (!('auth' in raw)) return
  const auth = catalogRecord(raw.auth, ['apiKeyRef', 'credentialProvider'], `${path}.auth`)
  if (Object.keys(auth).length !== 1)
    catalogError(`${path}.auth`, 'choose exactly one credential mode')
  if ('apiKeyRef' in auth) {
    if (source?.id === CODEX_SOURCE)
      catalogError(`${path}.auth`, 'openai-codex requires credentialProvider OAuth')
    catalogString(auth.apiKeyRef, `${path}.auth.apiKeyRef`)
    credentialRef(auth.apiKeyRef)
  } else if (source === undefined)
    catalogError(`${path}.auth`, 'credentialProvider needs an installed source to own the grant')
  else if (auth.credentialProvider !== source.id)
    catalogError(`${path}.auth`, 'credentialProvider must equal source')
}

/** Validate route URLs, headers, transport pins, and fallback session identifiers. */
function validateRouteTransport(
  raw: Record<string, unknown>,
  source: Provider | undefined,
  path: string,
): void {
  if ('baseURL' in raw) {
    catalogString(raw.baseURL, `${path}.baseURL`)
    let url: URL
    try {
      url = new URL(raw.baseURL)
    } catch {
      catalogError(path, 'invalid baseURL')
    }
    if (!HTTP_PROTOCOLS.includes(url.protocol) || url.username || url.password || url.hash)
      catalogError(path, 'invalid baseURL')
  }
  if ('headers' in raw) validateHeaders(raw.headers, `${path}.headers`)
  if (
    'transport' in raw &&
    (!TRANSPORTS.includes(raw.transport as string) || source?.id !== CODEX_SOURCE)
  ) {
    catalogError(`${path}.transport`, 'transport requires openai-codex and a supported mode')
  }
  if ('fallbackSessionId' in raw) {
    catalogString(raw.fallbackSessionId, `${path}.fallbackSessionId`)
    if (source?.id !== GO_SOURCE)
      catalogError(path, 'fallbackSessionId requires opencode-go source')
  }
  if (source === undefined && !('baseURL' in raw))
    catalogError(`${path}.baseURL`, 'a route with no installed source must declare its endpoint')
}

/** Validate an optional explicit per-request output token cap against model capacity. */
function validateDefaultMaxTokens(
  spec: Record<string, unknown>,
  overrides: Partial<Model<Api>> | undefined,
  template: Model<Api> | undefined,
  location: string,
  configuredMaxTokens: Map<string, number>,
): void {
  if (!('defaultMaxTokens' in spec)) return
  catalogNumber(spec.defaultMaxTokens, `${location}.defaultMaxTokens`, true)
  const limit = spec.defaultMaxTokens as number
  const maxTokens = overrides?.maxTokens ?? template?.maxTokens
  if (maxTokens === undefined)
    catalogError(location, 'unknown model requires complete metadata: missing maxTokens')
  if (limit > maxTokens) catalogError(`${location}.defaultMaxTokens`, 'exceeds model maxTokens')
  configuredMaxTokens.set(spec.id as string, limit)
}

/** Validate required fields, token defaults, and protocol compatibility for one model entry. */
function resolveModelProtocolAndLimits(
  spec: Record<string, unknown>,
  overrides: Partial<Model<Api>> | undefined,
  template: Model<Api> | undefined,
  installed: readonly Model<Api>[] | undefined,
  declaredApi: string | undefined,
  location: string,
  configuredMaxTokens: Map<string, number>,
): Api {
  if (!template) {
    for (const key of REQUIRED_METADATA) {
      // A route with no installed source states the protocol once, for every model it serves.
      if (key === 'api' && declaredApi !== undefined) continue
      if (!overrides || !(key in overrides))
        catalogError(location, `unknown model requires complete metadata: missing ${key}`)
    }
  }
  validateDefaultMaxTokens(spec, overrides, template, location, configuredMaxTokens)
  const api = (overrides?.api ?? template?.api ?? declaredApi) as Api
  // Inherited compatibility and thinking metadata belong to the template's protocol.
  if (template && api !== template.api)
    catalogError(`${location}.metadata.api`, 'cannot change a template-backed protocol')
  if (declaredApi !== undefined && api !== declaredApi)
    catalogError(
      `${location}.metadata.api`,
      'a route with no installed source speaks its declared protocol',
    )
  if (installed !== undefined && !installed.some((model) => model.api === api))
    catalogError(location, `source does not describe API ${api}`)
  return api
}

/** Validate and materialize one explicit model declaration within a route. */
function resolveDeclaredModel(
  entry: unknown,
  index: number,
  input: CatalogProvider,
  installed: readonly Model<Api>[] | undefined,
  declaredApi: string | undefined,
  sourceBaseUrl: string | undefined,
  names: Set<string>,
  configuredMaxTokens: Map<string, number>,
): Model<Api> {
  const declaration = `provider "${input.id}".models[${index}]`
  const spec = catalogRecord(entry, MODEL_FIELDS, declaration)
  catalogString(spec.id, `${declaration}.id`)
  catalogString(spec.name, `${declaration}.name`)
  // One refused declaration must be repairable from the message alone: an
  // index into a catalog that runs to dozens of entries names neither the
  // route nor the model, which is how a stale id a newer line's vendor
  // dropped reached a reader as provider.models[5].
  const location = `${declaration} "${spec.id}"`
  const aliases = 'aliases' in spec ? catalogStrings(spec.aliases, `${location}.aliases`) : []
  for (const name of [spec.id, ...aliases]) {
    if (names.has(name)) catalogError(location, `duplicate model id or alias ${name}`)
    names.add(name)
  }
  if ('template' in spec) catalogString(spec.template, `${location}.template`)
  const template = installed?.find((model) => model.id === (spec.template ?? spec.id))
  if ('template' in spec && !template) catalogError(location, `unknown template ${spec.template}`)
  if ('metadata' in spec)
    validateMetadata(
      spec.metadata,
      template?.api ?? declaredApi,
      THINKING_LEVELS,
      `${location}.metadata`,
    )
  const overrides = spec.metadata as Partial<Model<Api>> | undefined
  const api = resolveModelProtocolAndLimits(
    spec,
    overrides,
    template,
    installed,
    declaredApi,
    location,
    configuredMaxTokens,
  )
  const baseUrl = input.baseURL ?? template?.baseUrl ?? sourceBaseUrl
  if (baseUrl === undefined) catalogError(location, 'unknown model requires provider baseURL')
  return freezeCatalogValue(
    structuredClone({
      ...template,
      ...overrides,
      id: spec.id,
      name: spec.name,
      api,
      provider: input.id,
      baseUrl,
    }) as Model<Api>,
  )
}

/** A standalone builder validates its complete declaration before constructing any adapter profile. */
export function buildCatalogProfile(input: CatalogProvider): CompatPiAiProviderProfile {
  const path = 'provider'
  const raw = catalogRecord(input, ROUTE_FIELDS, path)
  catalogString(raw.id, `${path}.id`)
  catalogString(raw.name, `${path}.name`)
  const { source, declaredApi } = resolveRouteSource(raw, path)
  validateRouteAuth(raw, source, path)
  validateRouteTransport(raw, source, path)
  if ('models' in raw === 'filter' in raw)
    catalogError(path, 'declare exactly one of models or filter')
  const declarations = 'filter' in raw ? undefined : raw.models
  if (declarations !== undefined && !Array.isArray(declarations))
    catalogError(`${path}.models`, 'expected an explicit array')
  if ('filter' in raw && source === undefined) catalogError(`${path}.filter`, FILTER_NEEDS_SOURCE)
  const installed = source?.getModels()
  const names = new Set<string>()
  const configuredMaxTokens = new Map<string, number>()
  const models =
    declarations === undefined
      ? filteredModels(
          raw.filter,
          source ?? catalogError(`${path}.filter`, FILTER_NEEDS_SOURCE),
          input,
          `${path}.filter`,
        )
      : declarations.map((entry, index) =>
          resolveDeclaredModel(
            entry,
            index,
            input,
            installed,
            declaredApi,
            source?.baseUrl,
            names,
            configuredMaxTokens,
          ),
        )
  const config = freezeCatalogValue(structuredClone(input))
  // A route with no installed source borrows no vendor behavior: pi-ai's own
  // implementation for the declared protocol streams it, under this route's facts.
  const routed: Provider =
    source === undefined
      ? createProvider({
          id: config.id,
          name: config.name,
          baseUrl: config.baseURL,
          headers: config.headers,
          auth: { apiKey: harnessApiKeyAuth(config.name) },
          models: freezeCatalogValue(models),
          api:
            (declaredApi === undefined ? undefined : PROTOCOL_STREAMS[declaredApi]) ??
            catalogError(`${path}.api`, PROTOCOL_REQUIRED),
        })
      : {
          id: config.id,
          name: config.name,
          baseUrl: config.baseURL ?? source.baseUrl,
          auth: detachedAuth(source.auth),
          getModels: () => freezeCatalogValue(models),
          stream: (model, context, options) =>
            source.stream(model, context, routeOptions(options, config)),
          streamSimple: (model, context, options) =>
            source.streamSimple(model, context, routeOptions(options, config)),
        }
  return freezeCatalogValue({
    provider: config.id,
    displayName: config.name,
    ...(config.auth !== undefined && 'apiKeyRef' in config.auth
      ? { apiKeyEnv: credentialRef(config.auth.apiKeyRef) }
      : {}),
    ...(config.baseURL === undefined ? {} : { baseURL: config.baseURL }),
    ...(config.headers === undefined ? {} : { headers: config.headers }),
    ...(config.transport === undefined ? {} : { transport: config.transport }),
    ...DEFAULT_PROFILE_LIMITS,
    retryPolicy: resolveRetryPolicy(undefined, ERROR_PREFIX + config.id),
    modelErrors: catalogMap<string, string>([]),
    configuredMaxTokens: catalogMap(configuredMaxTokens),
    piProvider: routed,
  })
}
