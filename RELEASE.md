# Release Policy

Applies to maintainers. Current release owner: repository owner
([`LICENSE`](LICENSE)).

## Versioning

[SemVer](https://semver.org). While at 0.x, minor bumps may contain breaking
changes; patch bumps are fixes only. The git tag (`vX.Y.Z`) and `package.json`
`version` must always match. The tag workflow fails before publish when they do
not.

## Gates — all required before tagging

1. Candidate lands on `main` as a signed push.
2. `pre-push` passed on the exact pushed SHA.
3. Locally on that SHA: `pnpm typecheck`, `pnpm test`, `node
   tools/harness-matrix.mjs`, `pnpm run build`, `pnpm run test:build`, `pnpm
   test:release`, `npm audit signatures`, `pnpm audit --audit-level high`, and
   `node tools/pack-smoke.mjs`.
4. Dogfooding: install the packed candidate into a plugin profile whose
   harness is a verified release listed in `dsh.compatibility.dshReleases`
   (within `dsh.compatibility.dsh` in `package.json`) and drive a real session
   through **both** routes — OpenCode Go with a stored key, OpenAI Codex after
   `dsh-provider-extra-login`. Unit tests do not prove a real account
   authenticates or a remote gateway accepts the session header.
5. README accuracy pass: every documented command, profile path, and credential
   reference still behaves as written.
6. A published npm version is immutable. A broken release is forward-fixed,
   never unpublished (see [Rollback](#rollback)).

## Harness matrix

The plugin mounts harness packages and peers on harness modules, so
`dsh.compatibility.dsh` is the range its peers and a profile accept, and
`dsh.compatibility.dshReleases` lists the releases that passed the gates. Every
harness peer carries that same range. The range has two readers, and it must
satisfy both:

- **The dsh plugin gate.** `@deepseek-ai/dsh-app-boot` checks each row's harness
  peers with `semver.satisfies(runtimeVersion, range, { includePrerelease: true
  })` before it mounts the row, and reports the row incompatible when a peer
  refuses the host. A `*` peer admits every host, including lines whose model
  vendor this plugin cannot serve, so such a host failed the first turn instead
  of refusing the row. The gate also reads prereleases anywhere inside a range,
  so an upper bound is spelled `<X.Y.Z-0`: `<0.3.0` admits `0.3.0-rc.1` there,
  and `<0.3.0-0` does not.
- **npm peer resolution.** Strict semver admits a prerelease only through a
  comparator that names its own `X.Y.Z` tuple. A range that spans lines, such as
  `>=0.2.0-rc.1 <0.3.0-0`, refuses `0.2.1-rc.2` and resolves a second framework
  copy beside the host's. So each `X.Y.Z` tuple that has a verified prerelease
  gets an alternative of its own, and the lower bound names that prerelease
  line.

A mounted package either accepts that range or names one verified release, the
way the harness's own bundles pin.

The model adapter's vendor peer is bounded by the vendor lines the verified
releases ship: this plugin builds a provider out of it and hands that object to
the host's adapter seam, so a peer that excludes the vendor a served line pins
resolves a private older copy under the plugin and fails the first turn against
the host's newer request shapes (`0.2.0-rc.2` with `0.85.1`). pi-ai `1.3.0`
dropped `deepseek-v4-flash`, the template the `0.8.x` plugin line cloned. The
shipped extra now clones `deepseek-v4.1-flash`, which pi-ai `0.87.1` and
`1.1.0` through `1.9.0` carry and `0.85.1` does not. The gates ran on
`0.2.1-rc.2`, `0.2.1-rc.3`, `0.2.2-rc.1`, `0.2.2-rc.5`, `0.3.0-rc.2`, and
`0.3.0-rc.4`, with
this repository's lockfile resolving pi-ai up to `1.9.0`, so the vendor peer is
`>=1.1.0 <1.10.0-0`, capped below the next vendor minor because a minor can
drop a template id. Hosts on pi-ai
`0.x` stay on the `0.8.x` plugin line until a gate run verifies them.
`tools/harness-matrix.mjs` reads the vendor pins from `LINE_VENDOR_PINS` and
refuses a peer that cannot admit one, or that has no upper bound.

`node tools/harness-matrix.mjs` guards the matrix offline and `check` runs it:
the range is spelled as `>=lower <upper` alternatives bounded at `-0`, every
verified release lies inside it under both readers, every mounted package
accepts the range or names a verified release, every harness peer names the
range or one verified release and is never `*`, every aliased install names one,
and the harness devDependencies compile against exactly one verified release.
The `pre-push` hook (`.githooks/pre-push.d/30-harness-registry`) runs the same
tool with `--check-registry` on the pushed tip. It fails when
`@deepseek-ai/dsh@latest` is not a verified release and has aged past the
`minimumReleaseAge` window in `pnpm-workspace.yaml`, or when the registry
cannot be read. A newer release still inside the window only prints a warning,
because pnpm cannot install it yet.

That failure is the matrix bump, and it is a release-sized change:

1. Run `node tools/harness-matrix.mjs --check-registry` to read the release the
   harness now serves as `latest`.
2. Add it to `dsh.compatibility.dshReleases`, raise the `@deepseek-ai/dsh-*`
   `devDependencies` to it, and raise every mounted package and aliased install
   that names a release to it as well; record the model vendor it ships in
   `LINE_VENDOR_PINS`; `dsh.compatibility.dsh` and the harness peers widen only
   when the whole line's gates pass, with a new `>=X.Y.Z-<pre> <X.Y.(Z+1)-0`
   alternative when the release is a prerelease of a new tuple, and a package
   that serves the older line stays behind.
3. `pnpm install`, then run every gate above. The hook blocks only after the
   release has aged past the release-age window, so the install normally needs
   no exemption. pnpm checks every lockfile entry against the window even on a
   frozen install, so a bump that must land earlier exempts each entry still
   inside the window in `pnpm-workspace.yaml` by its exact `name@version`,
   never a name pattern or a scope, so no later release inherits the exemption.
   Such an exemption is a supply-chain waiver and needs owner approval. Record
   when the youngest entry leaves the window, and drop the whole list after
   that.
4. Dogfood a real session against the new release before it ships: install the
   packed candidate into a cloned home's profile and drive a real surface
   through the routes this plugin owns.
5. Land the bump on `main` and ship it with the next patch release.

## Release identity and authority

Static identity lives in [`scripts/npm/target.env`](scripts/npm/target.env).
Load it before every helper action:

```sh
set -a; . scripts/npm/target.env; set +a
```

Per-release values are exported for one release only and are never stored in the
repository: `PKG_VERSION`, `SOURCE_SHA`, `ARTIFACT`, `ARTIFACT_INTEGRITY`.

The helper is [`scripts/npm/release.py`](scripts/npm/release.py); [`pnpm
test:release`](tests/release) exercises its guards through synthetic CLIs, and
CI runs that suite on every change. No helper action writes to npm or GitHub
without its own `CONFIRM=<action>` value. `DRY_RUN=1` prints the exact mutation
instead of running it. Reading this policy, passing preflight, or exporting a
variable is not approval.

The helper rejects a redirected registry before it acts: it reads the effective
`registry` and `@sagmans:registry` configuration and fails closed unless both
resolve to `https://registry.npmjs.org/`. The trust commands refuse unknown
flags, so that check replaces pinning the scoped key on the command line.

Trust reads need an interactive terminal. npm starts its browser two-factor
approval only when stdin and stdout are terminals, so the helper gives those
reads a pseudo-terminal and mirrors the approval URL to stderr; approve it in a
browser when the helper pauses.

Prerequisites: uv with a managed Python 3.11 or newer, npm 11.15.0 or newer, authenticated
`npm` and `gh` CLIs, repository administration access, and a clean checkout.

## First publication (`v0.1.0` only)

npm requires a package to exist before trusted publishing can be configured, so
the `v0.1.0` tag verifies but skips the publish job in
[`release.yml`](.github/workflows/release.yml). The release owner publishes that
version by hand from a clean checkout of the exact signed tag. Keep the reviewed
artefact outside the checkout and unchanged until publication completes.

```sh
set -a; . scripts/npm/target.env; set +a
export PKG_VERSION='0.1.0'
export SOURCE_SHA="$(git rev-parse HEAD)"
export ARTIFACT_DIR='/tmp/dsh-provider-extra-release'
mkdir -p "${ARTIFACT_DIR}"
# npm, not pnpm: the helper compares the packed manifest with the checkout
# byte-for-byte, and only npm's tarball embeds the manifest unchanged.
npm pack --pack-destination "${ARTIFACT_DIR}"
export ARTIFACT="${ARTIFACT_DIR}/sagmans-dsh-provider-extra-${PKG_VERSION}.tgz"
export ARTIFACT_INTEGRITY="sha512-$(openssl dgst -sha512 -binary "${ARTIFACT}" | openssl base64 -A)"
```

Review the packed inventory and confirm the artefact came from the reviewed SHA.
Then preview and publish:

```sh
DRY_RUN=1 uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py preflight
DRY_RUN=1 uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py bootstrap-publish
CONFIRM=bootstrap-publish uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py bootstrap-publish
```

`bootstrap-publish` refuses an existing package, publishes the reviewed tarball
with lifecycle scripts disabled, and verifies the delivered integrity. Local
publication cannot generate provenance; provenance begins with the OIDC releases
that follow. The registry can take minutes to serve a version it has already
accepted — observed at about six minutes for the tarball — so the helper repeats
a read that did not complete, then reports; a read that answered with the wrong
identity is not repeated, and a publication is never retried. If the result is
ambiguous, inspect the registry before any retry.

## Recurring release controls (once, after the bootstrap)

Each remote action needs its own approval. Preview first, then confirm:

```sh
DRY_RUN=1 uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py setup-github-release
CONFIRM=setup-github-release uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py setup-github-release

DRY_RUN=1 uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py configure-trust
CONFIRM=configure-trust uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py configure-trust

DRY_RUN=1 uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py harden-publishing
CONFIRM=harden-publishing uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py harden-publishing
```

- `setup-github-release` creates the `npm-release` environment, which admits
  only `v*` tags and has no required reviewer, and an admin-only `v*` tag
  ruleset. The ruleset makes the signed tag push the release approval. It
  refuses to overwrite conflicting existing controls. GitHub drops role-based
  bypass actors when a repository changes owner, which leaves tag creation
  closed even to the release owner, so after a move confirm the ruleset still
  admits a human before tagging.
- `configure-trust` binds publication to this repository's `release.yml` on the
  `npm-release` environment. The registry answers a publish grant with stage
  publish included, so that pair is the accepted configuration; a stage-only
  grant carries no publish authority and is refused, as is any conflicting
  existing trust.
- `harden-publishing` requires two-factor authentication for publication and
  disallows traditional tokens, so the OIDC flow is the only publish path.
  Confirm the package settings on npmjs.com afterwards; the helper does not
  claim MFA readback.

Then verify identity, integrity, public access, and the exact trust. The trust
read asks for browser approval, so run it from an interactive terminal:

```sh
DRY_RUN=1 uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py verify
uv run --no-project --python-preference only-managed python \
  scripts/npm/release.py verify
```

## Tagging a release

Draft the GitHub release notes against the candidate SHA before tagging. Tag
creation for `v*` is restricted to repository admins by the ruleset above.

```sh
git tag -s -a "v${PKG_VERSION}" -m "v${PKG_VERSION}" <candidate-sha>
git push origin "v${PKG_VERSION}"
```

The tag push runs `release.yml`: it re-verifies the candidate, then the publish
job publishes automatically through OIDC trusted publishing with automatic
provenance. Only an admin can push a `v*` tag, so the signed tag push is the
release approval; the `npm-release` environment has no required reviewer. Create
the GitHub release from the tag using the drafted notes after publication
succeeds.

## Rollback

- **Bad tag or release:** keep the signed tag, source SHA, and GitHub release
  record intact. npm versions are immutable, and deleting references breaks the
  source chain. Deprecate instead, mark the GitHub release as broken, and ship a
  patch release:

  ```sh
  npm deprecate "@sagmans/dsh-provider-extra@<version>" "<reason>; use @sagmans/dsh-provider-extra@<replacement> instead"
  ```

- **Bad route behaviour:** patch release; never disable a running profile or
  rewrite a user's stored conversations or credentials.
- **Publish gate:** to require a human approval after the tag push again, add a
  required reviewer to the `npm-release` environment in the repository settings.
  `setup-github-release` then reports that environment as a conflict until its
  expected protections change too.
- **Broken trust configuration:** fix it with `configure-trust` after inspecting
  `npm trust list`; revoking credentials or changing account security needs
  separate approval.
