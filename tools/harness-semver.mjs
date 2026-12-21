/**
 * Semver ordering and range evaluation shared by the harness matrix guard.
 *
 * The range is read twice because two readers apply it: the dsh plugin gate
 * admits prereleases anywhere inside it, while npm's strict peer resolution
 * admits a prerelease only through a comparator naming its own `X.Y.Z` tuple.
 */

/** X.Y.Z with optional dot-separated prerelease identifiers, as semver spells them. */
const VERSION_PATTERN = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$/u

/** One comparator: an operator this guard reads and the version it bounds. */
const COMPARATOR_PATTERN = /^(>=|<=|>|<|=)?(\S+)$/u

/** The one spelling a compatible-range alternative takes: an inclusive lower and an exclusive upper bound. */
const RANGE_ALTERNATIVE_PATTERN = /^>=\S+ <\S+$/u

/**
 * The prerelease an upper bound carries so it also refuses the bound's own
 * prereleases: `<0.3.0` admits `0.3.0-rc.1` wherever prereleases are read,
 * `<0.3.0-0` does not, because `0` is the lowest prerelease semver orders.
 */
const LOWEST_PRERELEASE = '0'

/**
 * One version split into its release tuple and prerelease identifiers.
 * @throws Error when the value is not a plain semver version.
 */
function parseVersion(value) {
  const match = VERSION_PATTERN.exec(value ?? '')
  if (match === null) throw new Error(`unsupported version: ${String(value)}`)
  return {
    numbers: [Number(match[1]), Number(match[2]), Number(match[3])],
    prerelease:
      match[4] === undefined
        ? []
        : match[4].split('.').map((part) => (/^\d+$/u.test(part) ? Number(part) : part)),
  }
}

/** Orders two prerelease identifiers: numeric before alphanumeric, each by its own kind. */
function compareIdentifiers(left, right) {
  if (typeof left === 'number' && typeof right === 'number') return left - right
  if (typeof left === 'number') return -1
  if (typeof right === 'number') return 1
  return left === right ? 0 : left < right ? -1 : 1
}

/** Orders two parsed versions with semver's rule that a prerelease precedes its release. */
function compareParsed(a, b) {
  for (let index = 0; index < a.numbers.length; index += 1) {
    if (a.numbers[index] !== b.numbers[index]) return a.numbers[index] - b.numbers[index]
  }
  if (a.prerelease.length === 0) return b.prerelease.length === 0 ? 0 : 1
  if (b.prerelease.length === 0) return -1
  for (let index = 0; index < Math.max(a.prerelease.length, b.prerelease.length); index += 1) {
    // A shorter identifier list that matches so far is the earlier prerelease.
    if (a.prerelease[index] === undefined) return -1
    if (b.prerelease[index] === undefined) return 1
    const order = compareIdentifiers(a.prerelease[index], b.prerelease[index])
    if (order !== 0) return order
  }
  return 0
}

/** Orders X.Y.Z[-pre] with semver's rule that a prerelease precedes its release. */
export function compareVersions(left, right) {
  return compareParsed(parseVersion(left), parseVersion(right))
}

/**
 * The comparators of a caret, in node-semver's own expansion: the upper bound
 * carries the lowest prerelease, and on 0.x the caret keeps the minor (or, on
 * 0.0.x, the patch) — `^0.85.1` admits 0.85.x and never 0.87.
 */
function caretComparators(version) {
  const [major, minor, patch] = version.numbers
  const upper = major > 0 ? [major + 1, 0, 0] : minor > 0 ? [0, minor + 1, 0] : [0, 0, patch + 1]
  return [
    { operator: '>=', version },
    { operator: '<', version: { numbers: upper, prerelease: [LOWEST_PRERELEASE] } },
  ]
}

/**
 * A declared range as comparator sets, one per `||` alternative.
 * `*` is an empty set; a token this guard cannot read makes the whole range
 * unreadable, so a misread range is reported instead of read as an admission.
 * @param declared - the range as the manifest writes it.
 * @returns the comparator sets, or undefined when any token is unreadable.
 */
export function parseRange(declared) {
  const sets = []
  for (const part of String(declared).split('||')) {
    const alternative = part.trim()
    if (alternative === '') return undefined
    if (alternative === '*') {
      sets.push([])
      continue
    }
    const set = []
    for (const token of alternative.split(/\s+/u)) {
      try {
        if (token.startsWith('^')) {
          set.push(...caretComparators(parseVersion(token.slice(1))))
          continue
        }
        const match = COMPARATOR_PATTERN.exec(token)
        if (match === null) return undefined
        set.push({ operator: match[1] ?? '=', version: parseVersion(match[2]) })
      } catch {
        return undefined
      }
    }
    sets.push(set)
  }
  return sets
}

/** Whether one comparator admits a parsed version, ignoring prerelease policy. */
function comparatorAdmits(comparator, version) {
  const order = compareParsed(version, comparator.version)
  switch (comparator.operator) {
    case '>=':
      return order >= 0
    case '>':
      return order > 0
    case '<=':
      return order <= 0
    case '<':
      return order < 0
    default:
      return order === 0
  }
}

/** Whether a comparator names a prerelease of the version's own X.Y.Z tuple. */
function namesPrereleaseOf(comparator, version) {
  return (
    comparator.version.prerelease.length > 0 &&
    comparator.version.numbers.every((number, index) => number === version.numbers[index])
  )
}

/**
 * Whether a declared range admits one version, the way node-semver's
 * `satisfies` answers it.
 *
 * @param declared - the range as the manifest writes it.
 * @param version - one exact version.
 * @param options.includePrerelease - read prereleases anywhere inside the
 *   range, as the dsh plugin gate does; otherwise only through a comparator
 *   naming the version's own tuple, as npm's peer resolution does.
 * @returns whether some alternative admits the version; false for an unreadable range.
 */
export function satisfiesRange(declared, version, { includePrerelease = false } = {}) {
  const sets = parseRange(declared)
  if (sets === undefined) return false
  const parsed = parseVersion(version)
  return sets.some(
    (set) =>
      set.every((comparator) => comparatorAdmits(comparator, parsed)) &&
      (parsed.prerelease.length === 0 ||
        includePrerelease ||
        set.some((comparator) => namesPrereleaseOf(comparator, parsed))),
  )
}

/**
 * Whether one alternative of a vendor range is one this guard can verify:
 * open, or bounded above. An alternative with no upper bound admits vendor
 * minors nobody verified, and a vendor minor can drop catalog ids this plugin
 * templates from (1.3.0 dropped `deepseek-v4-flash`).
 */
function isBoundedAlternative(set) {
  return (
    set.length === 0 ||
    set.some(
      (comparator) =>
        comparator.operator === '<' || comparator.operator === '<=' || comparator.operator === '=',
    )
  )
}

/** Whether every alternative of a declared vendor range is a shape this guard verifies. */
export function isVerifiableRange(declared) {
  const sets = parseRange(declared)
  return sets !== undefined && sets.length > 0 && sets.every(isBoundedAlternative)
}

/**
 * Whether a declared vendor range admits one released vendor version. Only the
 * shapes {@link isVerifiableRange} accepts reach here, so an unreadable range is
 * reported instead of being read as an admission.
 *
 * @param declared - the range as the manifest writes it.
 * @param version - one exact X.Y.Z the served line ships.
 * @returns whether some alternative admits that version.
 */
export function admitsVersion(declared, version) {
  return satisfiesRange(declared, version)
}

/**
 * The problems of the compatible range itself: every alternative must be a
 * bounded `>=lower <upper-0` pair, so both readers agree on where it ends.
 */
export function checkRangeShape(compatibility) {
  // The spelled form is required, not just its meaning: a caret or tilde reads
  // the same to semver but hides where a line ends from the reader.
  const spelled = String(compatibility ?? '')
    .split('||')
    .every((part) => RANGE_ALTERNATIVE_PATTERN.test(part.trim()))
  const sets = spelled ? parseRange(compatibility) : undefined
  const bounded =
    sets !== undefined &&
    sets.length > 0 &&
    sets.every((set) => set.length === 2 && set[0].operator === '>=' && set[1].operator === '<')
  if (!bounded) {
    return [
      'dsh.compatibility.dsh must declare ">=lower <upper" alternatives joined by "||", found ' +
        String(compatibility),
    ]
  }
  const open = sets
    .map((set) => set[1].version)
    .filter(
      (upper) => upper.prerelease.length !== 1 || upper.prerelease[0] !== Number(LOWEST_PRERELEASE),
    )
  return open.map(
    (upper) =>
      'dsh.compatibility.dsh bounds a line at <' +
      upper.numbers.join('.') +
      (upper.prerelease.length === 0 ? '' : `-${upper.prerelease.join('.')}`) +
      ", which the dsh plugin gate reads as admitting that line's prereleases; bound it at <" +
      upper.numbers.join('.') +
      '-' +
      LOWEST_PRERELEASE,
  )
}
