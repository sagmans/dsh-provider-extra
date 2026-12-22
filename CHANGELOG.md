# Changelog

All notable changes to `@sagmans/dsh-provider-extra` are recorded in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and
versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html) with
the 0.x caveat [RELEASE.md](RELEASE.md) states: while at 0.x, a minor bump may
carry a breaking change, and a patch carries only fixes.

## [Unreleased]

## [0.10.1] - 2026-12-22

### Compatibility

- Verified against DeepSeek Harness `0.3.0-rc.4`, the release the registry
  serves as `latest`, while keeping earlier verified lines including
  `0.2.2-rc.5` and `0.3.0-rc.2`. Moved harness `devDependencies` to `0.3.0-rc.4`
  with `cordis` `4.2.1` and `schemastery` `3.20.1`, and recorded `pi-ai` `1.9.0`
  for `0.3.0-rc.4` in `tools/harness-matrix.mjs`.

### Security

- The tag release workflow and `mise.toml` move to Node `24.24.0` for the
  December 2026 LTS security release; the runtime note in `README.md` updates to
  match.
- Development installs temporarily exempt the exact versions of DeepSeek Harness
  `0.3.0-rc.4` and its locked dependencies (379 packages) from the seven-day
  release-age window, with the owner's approval. Remove the waiver on or after
  `2026-12-24 12:21 UTC`, when the youngest entry
  (`@deepseek-ai/dsh-client-ui-tool@0.3.0-rc.4`) clears the window.

## [0.10.0] - 2026-12-16

### Compatibility

- Verified against DeepSeek Harness `0.3.0-rc.2`, the release the registry
  serves as `latest`, while keeping `0.2.1-rc.2`, `0.2.1-rc.3`, `0.2.2-rc.1`,
  and `0.2.2-rc.5` verified. Added the `>=0.3.0-rc.1 <0.3.1-0` range
  alternative to `dsh.compatibility.dsh` and the harness peers, widened the
  `cordis`, `schemastery`, and `@earendil-works/pi-ai` peers to
  `>=4.0.5 <4.3.0-0`, `>=3.18.5 <3.21.0-0`, and `>=1.1.0 <1.10.0-0`, and moved
  harness `devDependencies` to `0.3.0-rc.2` with `cordis` `4.2.0`,
  `schemastery` `3.20.0`, and `pi-ai` `1.9.0`.
- Preserved cross-line runtime compatibility across `0.2.x` and `0.3.x` hosts
  by validating API keys locally after `dsh-llm@0.3.0` removed
  `assertUsableApiKey`, supplying `requestImageBudgetCount` (`0.3.x`) alongside
  `requestImageMaxBytes` (`0.2.x`) while leaving optional `maxImageBytes` unset
  so model catalog image caps stay effective, and forwarding the `0.3.0` headless
  permission options (`--permission-mode`, `--approval-policy`, `--add-dir`)
  through `headless-startup`.

### Security

- The tag release workflow moves to Node `24.22.3` and `uv` `0.13.8`, matching
  `mise.toml`.
- Development installs lift `@modelcontextprotocol/server` (`<2.3.0` to `^2.3.1`)
  and `tar` (`>=7.0.0 <8.0.2` to `^8.0.2`) through scoped `pnpm-workspace.yaml`
  overrides to resolve transitive advisories in the `0.3.0-rc.2` development
  graph, and temporarily exempt the exact versions of DeepSeek Harness
  `0.3.0-rc.2` and its locked dependencies (389 packages) from the seven-day
  release-age window, with the owner's approval. Remove the
  `@earendil-works/pi-{ai,schema,telemetry}@1.9.0` entries on or after
  `2026-12-16 21:06 UTC` and the remaining waiver on or after
  `2026-12-21 08:57 UTC`, when the youngest entry
  (`@deepseek-ai/dsh-web-app@0.3.0-rc.2`) clears the window.
- Raised and retained the development lockfile floor for `cross-spawn` at
  `^7.1.2` (`>=7.0.0 <7.1.2`) for `GHSA-ghv9-86vm-4v8m` (`CVE-2026-137199`),
  `GHSA-m6qr-m48x-3xhh`, and `GHSA-w3gc-668g-rf8f`; its temporary release-age
  waiver cleared the seven-day window on `2026-12-06` and was retired.
- Retired the temporary release-age waiver for `0.2.2-rc.5` and its
  dependencies after every exempt version cleared the seven-day window.

## [0.9.2] - 2026-11-21

### Fixed

- The tag release workflow installs its pinned managed Python before the
  release checks run. The repository forbids implicit interpreter downloads, so
  a fresh runner had none, and the `0.9.1` run stopped before publishing.

## [0.9.1] - 2026-11-20

Not published: the release workflow could not find its managed Python.
Its changes ship in 0.9.2; the signed tag remains unchanged.

### Fixed

- The tag release workflow starts again. The repository now allows the pinned
  action that provisions the managed Python prerequisite, which it had refused,
  so the `0.9.0` run stopped before any job.

## [0.9.0] - 2026-11-20

Not published: the release workflow could not start. Its changes ship in
0.9.1; the signed tag remains unchanged.

### Added

- The Web and Desktop Models page renders a Codex **Sign in** control from this
  plugin. A host transport lists the harness authorization flows and relays one
  attempt by polling; a client slot registers into
  `settings.models.provider-card` for `llm-pi-ai` cards. No core patch, command
  palette, or restart is needed, and the resulting grant is the same
  `llm-pi-ai/openai-codex` record the CLI and the adapter read. Codex is the
  first allowed provider; the allowlist is one constant.

### Security

- Development installs exempt the exact versions of DeepSeek Harness
  `0.2.2-rc.5` and its dependencies (328 packages) from the seven-day
  release-age window, with the owner's approval. The exemption lasts until
  2026-11-25 13:21 UTC, when the youngest entry
  (`@deepseek-ai/dsh-web-app@0.2.2-rc.5`) is a week old; remove it then. The
  published package is unchanged.
- Retired the temporary release-age waiver for `0.2.2-rc.1` and its
  dependencies after every exempt version cleared the seven-day window.

- Development installs resolve `@modelcontextprotocol/client` `2.3.1` through
  the scoped `pnpm-workspace.yaml` override, clearing GHSA-6prh-2h8m-c8cw: the
  HTTP client transports and OAuth requests of earlier releases followed
  cross-origin redirects and re-sent custom headers and request bodies. The
  `@modelcontextprotocol/sdk` floor moves to `1.32.1` for the same advisory. The
  published package is unchanged.
- Development installs resolve `fflate` `0.8.3` and `fast-uri` `3.1.8` through
  scoped `pnpm-workspace.yaml` overrides, clearing GHSA-px8p-9vwx-vf98 (a
  malformed ZIP64 archive sends `unzipSync` into an infinite loop) and
  GHSA-hrr3-gc8f-f4qj (a percent-encoded host escapes case normalization). The
  published package is unchanged.
- Development installs resolve `zod` `4.6.7`, `undici` `8.12.2`, and `fast-uri`
  `3.1.9` through scoped `pnpm-workspace.yaml` overrides, clearing
  GHSA-mrhx-c7xc-m3w5 (oversized constrained collections exhaust memory during
  validation), GHSA-xjj6-f33q-929c, GHSA-4qv8-2p9j-2685, and GHSA-f72v-6w45-q472
  (denial of service through stacked content encodings or an unbounded
  EventSource buffer, and an integrity-check bypass), and GHSA-333x-w4r6-6crp,
  GHSA-w74x-v6f9-j3xg, GHSA-wjr9-j795-jxcr, and GHSA-xhq7-xmqj-769h (scheme
  injection, scheme spoofing, host confusion, and path equivalence in URI
  handling). The harness pins `zod` `4.4.3` and `undici` `8.11.2` exactly, so
  the overrides move them up a minor within the same major. `fast-uri` `3.1.9`
  is exempt from the release-age window until it ages out. The published package
  is unchanged.
- The daily harness-matrix job runs on Node.js `24.22.1` (was `24.20.0`), the
  24.x security release that fixes CVE-2026-111497 (Brotli decoder out-of-bounds
  write) and CVE-2026-105483 and CVE-2026-106069 (TLS hostname check bypass).
  Checks and tests pass on `24.22.1`. The published package is unchanged.
- Both release jobs also pin Node.js `24.22.1` instead of the runner's floating
  `24`, so the release can no longer verify or publish on an unpatched cached
  runtime. The published package contents are unchanged.

### Compatibility

- DeepSeek Harness `0.2.2-rc.5` with pi-ai `1.4.0` is now a verified release,
  and development builds compile against it. The supported range does not
  change. The harness narrowed the failure codes `LlmError` accepts and
  removed the agent registry's `roots()`, so the plugin raises its own codes
  through one typed helper and the headless service-tier override reads the live
  agent list when `roots()` is missing. Behaviour on earlier verified releases
  is unchanged. The gates ran with pi-ai `1.4.0`; a fresh `0.2.2-rc.5` host
  floats pi-ai through `^1.3.0` to a newer minor that the vendor peer does not
  admit yet, as `0.2.2-rc.1` hosts already did.
- DeepSeek Harness `0.2.2-rc.1` with pi-ai `1.4.0` is now a verified
  release, and development builds compile against it. The supported
  range is `>=0.2.1-rc.1 <0.2.2-0 || >=0.2.2-rc.1 <0.2.3-0`, so each
  harness tuple has an alternative that names its own prerelease
  line. The cordis and schemastery peers widen to `>=4.0.5 <4.2.0-0`
  and `>=3.18.5 <3.20.0-0`, because the `0.2.2` line ships `4.1.0`
  and `3.19.0`.

- DeepSeek Harness `0.2.1-rc.3` with pi-ai `1.4.0` is now a verified release,
  and development builds compile against it. The supported range does not
  change. The published package is unchanged.
- **Breaking:** Support DeepSeek Harness `0.2.1-rc.2` with pi-ai `1.4.0`, and
  drop hosts before `0.2.1-rc.1`. The supported range is now
  `>=0.2.1-rc.1 <0.3.0-0`, and the pi-ai peer is `>=1.1.0 <1.5.0-0`. Older hosts
  ship pi-ai `0.x` and are verified only with `0.8.1`; keep `0.8.1` there.
- The cordis and schemastery peers stop below their next minor:
  `>=4.0.5 <4.1.0-0` and `>=3.18.5 <3.19.0-0`. The caret ranges also admitted
  `4.1` and `3.19`, which no verified harness ships.
- The harness peers declare that range instead of `*`. The harness now refuses
  this plugin on a host it cannot serve, instead of failing the first turn. The
  upper bound `<0.3.0-0` keeps `0.3.0` release candidates out.

### Changed

- Pin repository tooling in `mise.toml`, `packageManager`, and
  `pyproject.toml`/`uv.lock`, enforce fail-closed Python (`ruff` format/lint,
  `mypy`) and shell (`shellcheck`, `shfmt`) checks across `pre-commit` and
  `pnpm run check`, verify tool floors before `pre-push` dependency install,
  and force online `pnpm audit` at `pre-push`. The published package is
  unchanged.
- Biome now refuses non-null assertions in the code and the tests. Sign-in and
  the managed catalog refuse a missing provider, sign-in flow, or credential
  store with a named error, in place of a `TypeError`. The behavior on valid
  input is the same.
- The pre-push hook now stops a step that hangs. Network reads, installs, test
  suites, builds and daemon calls each run under a limit. At the limit, the push
  fails and names the step and the elapsed time. The limits are constants at the
  top of each check.
- The daily hosted harness-matrix workflow is removed, so every check runs
  locally with free tools. The `pre-push` hook now reads the registry for a
  newer harness release on each push. It blocks once an unverified latest
  release has aged past the release-age window, and only warns before that.
  The published package is unchanged.
- Development checks lint and format the code with Biome `2.6.3`: the pre-commit
  hook checks the staged files, and `pnpm run check` checks the whole tree on
  every push. The code was reformatted once to the existing style. The published
  modules behave the same.
- Every release now waits out the one-week release-age window. The temporary
  exemptions for the 0.2.1-rc.2 harness set, its framework releases, pi-ai
  `1.3.0`, and `fast-uri` `3.1.9` are removed, because each entry has aged past
  the window. The published package is unchanged.
- Development tooling moves to `@types/node` 26.6.5 and `tsx` 4.23.15. The
  published package is unchanged.
- Development builds use TypeScript 7.0.2. The published modules behave the
  same; the compiler now writes rewritten relative import paths with single
  quotes.
- A signed `v*` tag push now publishes automatically through npm OIDC trusted
  publishing. Only admins can push a `v*` tag, so the tag push is the release
  approval, and the `npm-release` environment no longer waits for a reviewer.
  The release helper creates and accepts that reviewer-less environment, and
  `scripts/npm/target.env` names the tag-ruleset bypass user as `RELEASE_OWNER`
  instead of `REVIEWER`. The published package is unchanged.
- `AGENTS.md` states the trunk-based delivery flow: changes land by a signed
  push to `main`, not through a pull request.
- `README.md` states the trunk-based delivery flow: changes land by a signed
  push to `main`, not through a pull request.
- `RELEASE.md` states the trunk-based delivery flow: a harness matrix bump lands
  on `main`, `pre-push` is the gate on the pushed commit, and the release tag
  goes on the candidate commit.
- Dependency updates are maintained by hand on `main`; the automated update PR
  configuration is retired. Security alerts stay enabled for manual triage.

### Fixed

- Release-helper checks require uv-managed Python, including when the shell
  environment does not provide the usual Python path.
- `pre-push` now runs the `catalog-setup` tests against the real dogfood helper
  and blocks when the helper is missing. These tests used to skip, so a change
  to the helper's clone marker reached developers before any check saw it.
- `tools/catalog-setup.mjs` accepts a ready clone from the real clone helper. It
  stopped every real run with "clone marker does not match setup inputs" because
  it did not expect the helper's `ready=1` value. A half-seeded clone (`ready=0`)
  or a marker with no `ready` value is still refused. The published package is
  unchanged.
- The `pre-push` registry check reports a registry answer that is not a JSON
  object in one error line instead of a stack trace. The push still fails. The
  published package is unchanged.
- The shipped OpenCode Go extra `deepseek-flash` clones `deepseek-v4.1-flash`.
  pi-ai `1.3.0` removed `deepseek-v4-flash`, so the old template failed the
  route.
- `catalog-setup` verification lists models again on `0.2.1` hosts, which list a
  route's models only once its key resolves. It uses a local placeholder key,
  never a real credential.
- The source tests no longer hang when a catalog mount fails; they fail in about
  a second.
- The browser client build no longer depends on the TypeScript compiler API,
  which TypeScript 7 removes.

## [0.8.1] - 2026-10-14

### Compatibility

- Support Node.js 22, 24 and 26: `engines.node` is now `>=22.19.0` (was
  `^24.0.0`, which warned on Node 22 and 26), and typecheck plus tests pass on
  Node 22.19.0, 24.21.0 and 26.11.1. Development types move to `@types/node`
  26.6.4. Two tests adapt to its stricter `assert` message and optional
  `process.disconnect` typings.

## [0.8.0] - 2026-10-13

### Security

- Development installs resolve patched transitive dependencies through scoped
  `pnpm-workspace.yaml` overrides, clearing GHSA-6qxp-vccf-f47h
  (`@modelcontextprotocol/client`, `@modelcontextprotocol/sdk`),
  GHSA-jqcg-44mw-7w3h (`proxy-addr`), GHSA-ch52-4w7c-c8xp
  (`http-cache-semantics`), and GHSA-wq5f-xc86-pv6w (`sharp`) from the audit
  gate. The published package is unchanged.

### Fixed

- Codex Auto delegates to provider defaults without sending the rejected
  `service_tier: "auto"` value. Saved choices and native OpenAI Auto behavior
  remain unchanged.

### Added

- Plugin-owned OpenAI routes can select service tiers alongside Codex routes.
  Source-aware eligibility preserves aliases without applying paid policies to
  other OpenAI-compatible providers. Both streaming entry points preserve the
  selected tier on the wire.

- Web and Desktop provide `/service-tier` through the stock command popup,
  leaving the model selector unchanged.
- A plugin-owned headless startup overlay accepts invocation-only
  `--service-tier` overrides while retaining the stock runner.

### Changed

- Dependabot now proposes weekly updates for the SHA-pinned GitHub Actions, so
  CI pins keep receiving security fixes without manual tracking.
- Interactive tier choices use shared per-model plugin storage instead of
  profile-local configuration edits. Configured selections remain defaults until
  overridden; Provider default suppresses that fallback explicitly. Shared saves
  require private POSIX permissions and directory synchronization; Windows
  interactive persistence is unsupported.

## [0.7.0] - 2026-10-01

### Changed

- Agent guidance now requires signed version tags, matching GitHub releases,
  publication approval, and npm readback so published versions keep a complete
  source and release record without accidental republication.

### Added

- Explicit Auto and Fast selections appear beside effort on terminals with
  footer-hint support; Standard and provider default stay hidden.

- Codex service tiers can be selected per model route and saved in the owning
  profile Config. Auto, Standard, and Fast preserve existing authentication and
  transport. The provider owns its optional terminal shortcut and effort
  follow-up through the TUI keymap registry.

### Fixed

- Successive managed catalog changes no longer retain a retired ownership veto;
  active competing owners still prevent replacement.

## [0.6.0] - 2026-09-30

### Fixed

- A provider route serves the host's own model adapter instead of a private
  older copy. The `@earendil-works/pi-ai` peer admitted only `^0.85.1`, so a
  profile on the `0.2.0` line — whose harness ships `0.87.1` — resolved a second
  `0.85.1` under this plugin, and the provider built from it met the host's
  newer request vocabulary: on `0.2.0-rc.2` the first turn failed with
  `Cannot read properties of undefined (reading 'length')`. The peer now admits
  both vendor lines, and `tools/harness-matrix.mjs` refuses a peer that excludes
  the vendor a verified release ships.

### Added

- `tools/harness-matrix.mjs` guards the declared range, the verified releases,
  and what every harness package declares; `check`, CI, and a scheduled
  registry run all reach it. The pair drifts silently otherwise, and a drifted
  tree is what resolves a second copy of the framework beside the host's.

- `tests/harness-matrix.test.mjs` pins every rule that guard enforces, and
  `tests/config-backed-settings.spec.ts` pins extras mounting and committing on
  a harness line whose settings service publishes no section.

- `AGENTS.md` is added: the commands this tree runs, its file map, and the
  sharp edges a reader otherwise rediscovers. The gate order, the two sides of
  the harness matrix, the release-age exclusion a verified release needs, the
  synthetic-identifier rule the packaged examples are held to, and the rule that
  credential work stays out of the tree now read where an agent looks first
  rather than being inferred from CI and [RELEASE.md](RELEASE.md).

### Changed

- The supported harness line widens to `>=0.1.5-rc.1 <0.3.0`, and
  `dsh.compatibility.dshReleases` records the releases that passed the gates:
  `0.1.5-rc.2`, `0.1.5-rc.3`, `0.1.7-rc.2`, and `0.2.0-rc.2`. The harness
  `devDependencies` compile against `0.2.0-rc.2`, because a mounted release is
  one a range cannot reach: npm admits a prerelease only through a comparator
  naming its own `X.Y.Z` tuple. The harness peers stay `*` for the same
  reason, since a peer is resolved against the consumer's own tree and a range
  naming `0.1.5` cannot accept the `0.2.0` prerelease a profile already has.
  [RELEASE.md](RELEASE.md#harness-matrix) owns the rule.

- A refused catalog declaration names the route and the model it belongs to —
  `catalog provider "<route>".models[<index>] "<model>": unknown model requires
  complete metadata: missing <field>`. A model id a newer line's vendor dropped
  takes the profile's whole model selection down, and an index into a catalog of
  dozens of entries names neither the route nor the model a reader has to
  repair.

- The settings seams follow the line they mount on. A line that publishes forms
  over each entry's own Config has no section API, so the plugin installs no
  section there and the committing Loader re-applies the entry with the new
  extras; a line with no per-namespace reader reports a route it cannot declare
  instead of failing inside a sign-in. The 0.1.5 line's section behaves as
  before. The 0.2.0 line publishes the 0.1.7 shape — forms over an entry's own
  Config, addressed by profile entry id, and no per-namespace reader — so both
  newer lines take the same branch and no further seam moved.

- The settings-section schemas are left to inference rather than annotated with
  the interfaces they describe. A schemastery release on a verified line widens
  a required field's output to `string | Volatile<string>`, because a loader may
  pass that field as a getter, and an annotation in the declaration's own shape
  then fails to compile on that line. The section and the entry still read the
  same declaration form, because both are built from the same schema values.

- The Codex fixtures and the replayed transcript follow the installed line's own
  catalog and context factory. `0.2.0-rc.2` ships a pi-ai that drops the
  `gpt-5.4` id the fixtures hardcoded and brands the normalized context a
  provider receives, so a literal that matched one line leaves the other
  unrunnable.

- A catalog profile on the 0.1.7 and 0.2.0 lines disables two more base rows:
  from 0.1.7 on, the base registers the signed-in DeepSeek account as a
  provider, so the ownership preflight reports `CATALOG_OWNER_COLLISION` until
  `llm-deepseek-account` and `deepseek-account` carry the same override the
  earlier rows do ([docs/catalog.md](docs/catalog.md)).

- `pnpm-workspace.yaml` excludes the harness vendor's scope and its model
  adapter's vendor from the release-age window, because a verified release is
  published inside that window and a harness mount resolves those same vendors'
  packages: `0.2.0-rc.2` pins `@earendil-works/pi-ai` `^0.87.1`.

- The replayed tool-result case builds its fixture through the installed line's
  own message factory, because the two lines answer a tool call differently and
  a hand-written literal replays as model-visible content on whichever line it
  does not match.

[Unreleased]: https://github.com/sagmans/dsh-provider-extra/compare/v0.10.1...HEAD
[0.10.1]: https://github.com/sagmans/dsh-provider-extra/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/sagmans/dsh-provider-extra/compare/v0.9.2...v0.10.0
[0.9.2]: https://github.com/sagmans/dsh-provider-extra/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/sagmans/dsh-provider-extra/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/sagmans/dsh-provider-extra/compare/v0.8.1...v0.9.0
[0.8.1]: https://github.com/sagmans/dsh-provider-extra/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/sagmans/dsh-provider-extra/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/sagmans/dsh-provider-extra/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/sagmans/dsh-provider-extra/compare/v0.5.0...v0.6.0
