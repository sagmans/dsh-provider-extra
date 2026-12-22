#!/usr/bin/env node
/**
 * Harness matrix guard.
 *
 * This plugin's peers accept one compatible harness range while its sources
 * compile against a single verified release, and a tree where those disagree —
 * a peer narrowed to the pinned release, or a verified list naming a release the
 * sources never compiled against — is how an install resolves a private second
 * copy of the framework instead of the host's. The default mode checks the
 * matrix offline; --check-registry also reads the registry's latest and fails
 * when the harness has moved past the verified list and that release has
 * already aged past the install's release-age window.
 *
 * A vendor peer is placed here too, because a vendor is resolved by the
 * consumer's tree rather than by this repository: see {@link LINE_VENDOR_PINS}.
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  admitsVersion,
  checkRangeShape,
  isVerifiableRange,
  satisfiesRange,
} from './harness-semver.mjs'

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** The registry document that names the harness release a bare install resolves. */
const REGISTRY_URL = 'https://registry.npmjs.org/@deepseek-ai%2Fdsh'

/** A dead registry connection must end the push with an error, never hang it. */
const REGISTRY_TIMEOUT_MS = 30_000

/**
 * The workspace file and key that set the install's quarantine window. The
 * guard reads the same value pnpm enforces, so the two cannot drift.
 */
const WORKSPACE_FILE = 'pnpm-workspace.yaml'
const RELEASE_AGE_PATTERN = /^minimumReleaseAge:\s*(\d+)\s*$/mu
const MS_PER_MINUTE = 60_000

/** The scope and package prefix a harness release ships under, cordis excluded. */
const HARNESS_PACKAGE_PREFIX = '@deepseek-ai/dsh'

/** Whether a dependency name is a harness package this matrix has to place. */
function isHarnessPackage(name) {
  return name === HARNESS_PACKAGE_PREFIX || name.startsWith(`${HARNESS_PACKAGE_PREFIX}-`)
}

/** The releases the gates actually ran against, as declared by the manifest. */
export function verifiedReleases(manifest) {
  return Object.keys(manifest.dsh?.compatibility?.dshReleases ?? {})
}

/**
 * The model-adapter vendor each verified release ships, keyed by that release.
 *
 * This plugin builds a provider out of the vendor and hands it to the host's own
 * adapter seam, so both sides have to be the same copy: a peer that excludes the
 * vendor a served line pins does not fail the install, it resolves a private
 * older copy under this plugin, and the objects that copy builds then meet the
 * host's newer request vocabulary.
 */
const LINE_VENDOR_PINS = {
  '0.2.1-rc.2': { '@earendil-works/pi-ai': '1.3.0' },
  '0.2.1-rc.3': { '@earendil-works/pi-ai': '1.4.0' },
  '0.2.2-rc.1': { '@earendil-works/pi-ai': '1.4.0' },
  '0.2.2-rc.5': { '@earendil-works/pi-ai': '1.4.0' },
  '0.3.0-rc.2': { '@earendil-works/pi-ai': '1.9.0' },
  '0.3.0-rc.4': { '@earendil-works/pi-ai': '1.9.0' },
}

/** Verify each declared release is admitted by both the dsh gate and npm strict peers. */
function checkVerifiedReleases(compatibility, releases, problems) {
  for (const release of releases) {
    if (!satisfiesRange(compatibility, release, { includePrerelease: true })) {
      problems.push(
        `verified release ${release} lies outside the compatible range ${String(compatibility)}`,
      )
    } else if (!satisfiesRange(compatibility, release)) {
      // npm reads the same range for the peers and would refuse the host's
      // own release, resolving a second framework copy beside it.
      problems.push(
        `verified release ${release} is a prerelease npm peer resolution refuses under ${String(compatibility)}; give its X.Y.Z tuple an alternative of its own`,
      )
    }
  }
}

/** One declared placing, checked wherever a harness package may be named. */
function checkPlacing(name, declared, location, compatibility, releases, problems) {
  if (declared === compatibility || releases.includes(declared)) return
  problems.push(
    `${location} ${name} declares ${String(declared)}, which is neither the compatible range ${String(compatibility)} nor one of the verified releases ${releases.join(', ')}`,
  )
}

/** Verify mounted dependencies and peer dependencies follow the harness placing contract. */
function checkMountedAndPeers(manifest, compatibility, releases, problems) {
  for (const [name, declared] of Object.entries(manifest.dependencies ?? {})) {
    if (isHarnessPackage(name))
      checkPlacing(name, declared, 'mounted package', compatibility, releases, problems)
    // An aliased install carries the release of the line no range can reach.
    if (!String(declared).startsWith('npm:')) continue
    const aliased = /^npm:(.+)@([^@]+)$/u.exec(String(declared))
    if (aliased === null || !releases.includes(aliased[2])) {
      problems.push(
        `aliased dependency ${name} declares ${String(declared)}, whose version is not a verified release`,
      )
    }
  }
  // A peer carries the range, never `*`: the dsh plugin gate reads harness
  // peers before it mounts the plugin, and an open peer lets a host whose
  // vendor line this plugin cannot serve mount it and fail the first turn.
  for (const [name, declared] of Object.entries(manifest.peerDependencies ?? {})) {
    if (isHarnessPackage(name))
      checkPlacing(name, declared, 'peer dependency', compatibility, releases, problems)
  }
}

/** Verify every verified harness release's vendor dependency is admitted by our peer range. */
function checkVendorPins(manifest, releases, problems) {
  // A vendor version is resolved by the consumer's tree, not by the range this
  // manifest declares, so the peer is the only place that can keep one copy.
  for (const release of releases) {
    const pins = LINE_VENDOR_PINS[release]
    if (pins === undefined) {
      problems.push(
        `verified release ${release} has no recorded vendor pin; read its @deepseek-ai/dsh-llm-pi-ai dependencies and record them`,
      )
      continue
    }
    for (const [name, version] of Object.entries(pins)) {
      const declared = manifest.peerDependencies?.[name]
      if (declared === undefined) {
        problems.push(
          `peer dependency ${name} is missing, so the ${version} that line ${release} ships resolves a second copy beside the host's`,
        )
      } else if (!isVerifiableRange(declared)) {
        problems.push(
          `peer dependency ${name} declares ${String(declared)}, which this guard cannot verify against the ${version} line ${release} ships`,
        )
      } else if (!admitsVersion(declared, version)) {
        problems.push(
          `peer dependency ${name} declares ${String(declared)}, which does not admit ${version}, the vendor line ${release} ships`,
        )
      }
    }
  }
}

/** Verify devDependencies compile against a single verified harness release. */
function checkCompiledDevDeps(manifest, releases, problems) {
  const compiled = Object.entries(manifest.devDependencies ?? {}).filter(([name]) =>
    isHarnessPackage(name),
  )
  if (compiled.length === 0) problems.push('the manifest compiles against no harness package')
  const compiledVersions = new Set(compiled.map(([, declared]) => declared))
  if (compiledVersions.size !== 1)
    problems.push(`the harness devDependencies name ${compiledVersions.size} versions, not one`)
  for (const version of compiledVersions) {
    if (!releases.includes(version)) {
      problems.push(
        `the harness devDependencies compile against ${version}, which is not a verified release`,
      )
    }
  }
}

/**
 * Every inconsistency between the declared range, the verified releases, and
 * the harness packages this manifest mounts, peers on, or compiles against.
 *
 * @param manifest - the parsed package.json of this repository.
 * @returns one message per inconsistency; empty when the matrix holds.
 */
export function checkMatrix(manifest) {
  const problems = []
  const compatibility = manifest.dsh?.compatibility?.dsh
  const releases = verifiedReleases(manifest)
  const rangeProblems = checkRangeShape(compatibility)
  problems.push(...rangeProblems)
  if (releases.length === 0)
    problems.push('dsh.compatibility.dshReleases must name at least one verified release')
  if (rangeProblems.length === 0) checkVerifiedReleases(compatibility, releases, problems)
  checkMountedAndPeers(manifest, compatibility, releases, problems)
  checkVendorPins(manifest, releases, problems)
  checkCompiledDevDeps(manifest, releases, problems)
  return problems
}

/**
 * The install's release-age window in milliseconds, read from the workspace
 * file pnpm enforces it from.
 */
export function releaseAgeWindowMs(workspaceText) {
  const match = RELEASE_AGE_PATTERN.exec(workspaceText)
  if (match === null) throw new Error(`${WORKSPACE_FILE} sets no minimumReleaseAge`)
  return Number(match[1]) * MS_PER_MINUTE
}

/**
 * Whether an unverified latest release blocks the push. Only a release that
 * has aged past the window blocks: before that pnpm refuses to install it.
 */
export function isOverdueRelease(publishedAt, windowMs, now) {
  const published = Date.parse(publishedAt ?? '')
  if (Number.isNaN(published)) return true
  return now - published >= windowMs
}

/** The registry's own answer to which release a bare install would resolve. */
async function checkRegistry(releases, problems) {
  const windowMs = releaseAgeWindowMs(readFileSync(join(ROOT, WORKSPACE_FILE), 'utf8'))
  let response
  try {
    response = await fetch(REGISTRY_URL, { signal: AbortSignal.timeout(REGISTRY_TIMEOUT_MS) })
  } catch (error) {
    problems.push(`the registry read of ${REGISTRY_URL} failed: ${error.message}`)
    return
  }
  if (!response.ok) {
    problems.push(`the registry read of ${REGISTRY_URL} failed with HTTP ${response.status}`)
    return
  }
  let metadata
  try {
    metadata = await response.json()
  } catch (error) {
    problems.push(`the registry answer from ${REGISTRY_URL} is not valid JSON: ${error.message}`)
    return
  }
  if (metadata === null || typeof metadata !== 'object' || Array.isArray(metadata)) {
    problems.push(`the registry answer from ${REGISTRY_URL} is not a JSON object`)
    return
  }
  const latest = metadata['dist-tags']?.latest
  if (typeof latest !== 'string') {
    problems.push('the registry answered no latest dist-tag')
    return
  }
  if (releases.includes(latest)) {
    console.log(`harness-matrix: registry latest ${latest} is verified`)
    return
  }
  const publishedAt = metadata.time?.[latest]
  const bump =
    'add it to dsh.compatibility.dshReleases, raise the harness devDependencies and every mounted harness package, then dogfood; RELEASE.md owns the bump'
  if (isOverdueRelease(publishedAt, windowMs, Date.now())) {
    problems.push(
      `the harness publishes ${latest} as latest (published ${String(publishedAt)}), which is past the release-age window and not a verified release`,
    )
    console.error(`harness-matrix: ${bump}`)
    return
  }
  console.error(
    `harness-matrix: warning: the harness publishes ${latest} as latest (published ${publishedAt}), which is not a verified release; it is still inside the release-age window, so ${bump} once it ages out`,
  )
}

async function main() {
  const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  const problems = checkMatrix(manifest)
  if (process.argv.includes('--check-registry'))
    await checkRegistry(verifiedReleases(manifest), problems)
  if (problems.length > 0) {
    console.error('harness-matrix: the matrix is inconsistent')
    for (const problem of problems) console.error(`  - ${problem}`)
    process.exit(1)
  }
  const compiled = Object.entries(manifest.devDependencies ?? {})
    .filter(([name]) => isHarnessPackage(name))
    .map(([, declared]) => declared)
  console.log(
    'harness-matrix: ok (' +
      verifiedReleases(manifest).length +
      ' verified, compiled ' +
      [...new Set(compiled)].join(', ') +
      ', range ' +
      String(manifest.dsh?.compatibility?.dsh) +
      ')',
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main()
