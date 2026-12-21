/** Packaged examples must not become a second owner of personal model selections. */
const SYNTHETIC_PREFIX = 'example-'
const MODEL_FIELDS = new Set(['models', 'codexModels', 'extraModels', 'codexExtraModels'])

function isSynthetic(identifier) {
  return typeof identifier === 'string' && identifier.startsWith(SYNTHETIC_PREFIX)
}

function checkCatalogBlock(catalog, location, problems) {
  if (
    !Array.isArray(catalog.providers) ||
    catalog.providers.some(
      (provider) => !isSynthetic(provider.id) || typeof provider.source !== 'string',
    )
  ) {
    problems.push(`${location} contains a non-synthetic catalog provider selection`)
  }
  if (
    catalog.default &&
    (!isSynthetic(catalog.default.provider) || !isSynthetic(catalog.default.model))
  ) {
    problems.push(`${location} contains a non-synthetic catalog default`)
  }
}

function checkDeclaredModels(member, location, problems) {
  for (const model of member) {
    const identifiers =
      typeof model === 'string'
        ? [model]
        : [model.id, ...(model.template ? [model.template] : []), ...(model.aliases ?? [])]
    if (identifiers.some((identifier) => !isSynthetic(identifier)))
      problems.push(`${location} contains a non-synthetic model declaration`)
  }
}

/** The policy checks declarations, not a private denylist of an operator's models. */
export function checkSelections(value, location, problems = []) {
  if (Array.isArray(value)) {
    for (const entry of value) checkSelections(entry, location, problems)
    return problems
  }
  if (!value || typeof value !== 'object') return problems
  if (value.catalog !== undefined) checkCatalogBlock(value.catalog, location, problems)
  for (const [key, member] of Object.entries(value)) {
    if (MODEL_FIELDS.has(key) && Array.isArray(member))
      checkDeclaredModels(member, location, problems)
    checkSelections(member, location, problems)
  }
  return problems
}
