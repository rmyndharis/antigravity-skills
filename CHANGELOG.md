# Changelog

All notable changes to this project are documented here. This project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- GitHub Actions workflow (`publish.yml`) to publish releases to npm via OIDC Trusted Publishing with provenance.

## [2.0.1] - 2026-12-13

### Changed

- `ag-skills` rejects excess positional arguments instead of ignoring them silently.
- `search` accepts unquoted multi-word queries.
- Catalog tags expand common ecosystem synonyms (`kubernetes`/`k8s`, `go`/`golang`, `python` frameworks, `testing`, `postgres`, `node`) and ensure every skill has at least one tag.
- Skill validation rejects `[Extended thinking:]` notes in Markdown bodies and enforces the 64-character folder-name limit when `name` is omitted.
- CI workflow declares `permissions: contents: read`.

### Fixed

- `installSkill` rejects empty or non-string paths, resolves paths before `lstat` so trailing separators or dot segments cannot bypass symlink checks, and uses canonical basenames for lock and staging directories.
- `doctor` distinguishes non-directory files, broken symlinks, and inaccessible parent directories from missing directories, renders `NOT WRITABLE` and `NOT ACCESSIBLE` in red, handles unreadable vaults without crashing, and validates JSON catalog files.
- `list`, `search`, and `stats` exit non-zero cleanly when the vault cannot be read.
- `install --bundle` checks `Object.hasOwn`, and malformed `bundles.json` or `aliases.json` shapes emit a warning.
- `normalize-frontmatter` coerces non-string `metadata` entries, avoids prototype collisions, preserves blank lines after frontmatter, and skips unchanged skills.
- `CATALOG.md` generation collapses newlines and escapes pipes across all columns, and aligns categories for payment, Web3, AI review, and API mock skills.
- `validate-chart.sh` uses `--dry-run=client` and exits non-zero when `helm dependency list` fails.
- Updated outdated GitHub Actions and embedding model examples in skills, aligned `/conductor-*` commands and skill prose, and added `## Safety` guidance to `database-migration`, `git-advanced-workflows`, and `gitlab-ci-patterns`.

## [2.0.0] - 2026-11-07

### Added

- `ai-core` bundle with the LLM and ML skills previously in `data-core`.

### Changed

- `--global` installs to `~/.gemini/config/skills`, which the Antigravity App, CLI, and IDE all read.
- Skills in the old `~/.gemini/antigravity/skills` stay in place; `doctor`, `installed --global`, and `update --global` point to them.
- Bundles are hand-picked, with at most 10 skills each.
- `core-dev` is language-agnostic; install language skills with `--tag`.
- Node.js 22 or later is declared in `engines`; CI tests Node 22 and 24.
- Catalog artifacts drop the `generatedAt` timestamp, so rebuilds without skill changes produce no diff.
- `npm run validate:skills` runs strict validation, matching CI.
- Validation rejects persona and "PROACTIVELY" descriptions, `$ARGUMENTS`, and Task tool steps.

### Removed

- `skills_cli.py`, the Python CLI; use the npm CLI instead.
- `scripts/` and `validation-baseline.json` from the npm package; the CLI never used them.

### Fixed

- `search` matches whole words, so short queries such as `ai` and `go` stop matching fragments of other words.
- Linkerd, Flux, and uv install snippets pin a release and verify its SHA-256 instead of piping a script into a shell.
- Workflow examples use `actions/upload-artifact@v4`; v3 no longer runs on GitHub.com.
- `linkerd-patterns` uses HTTPRoute and AuthorizationPolicy instead of the deprecated TrafficSplit and ServerAuthorization.
- `k8s-security-policies` no longer advertises PodSecurityPolicy, which Kubernetes removed in 1.25.
- Python examples use `datetime.now(timezone.utc)` instead of the deprecated `datetime.utcnow()`.
- Persona and "PROACTIVELY" descriptions now say what the skill does and when to use it.
- `$ARGUMENTS` placeholders and Task tool steps become instructions Antigravity can follow.
- Skill text no longer carries year stamps such as "2024/2025".
- `LICENSE` includes the upstream copyright notice for content ported from wshobson/agents.

## [1.3.1] - 2026-10-14

### Changed

- Package the manager as a dedicated plugin under `plugins/antigravity-skills-manager`, with the `/antigravity-skills-manager` command and documented npm installation paths.
- Replace selected skill directories completely during `update` or `install --force`, removing obsolete files and local edits; ordinary `install` still skips existing skills.
- Upgrade `yaml` to 2.9.1.

### Fixed

- Stage Node and Python skill replacements before activation, restore previous installations on failure, and retain recovery backups if restoration fails.
- Reject unsafe catalog paths, invalid aliases, symlinked skill trees, and overlapping installation paths.
- Correct catalog categories and metadata descriptions, remove references to absent helpers, and validate helper links and required headings outside code examples.
- Return schema-valid FastAPI errors and reject explicit null user updates in the REST API template.
- Keep the final evaluated winner in prompt optimization, export its results, and calculate metrics without NumPy.

## [1.3.0] - 2026-08-03

### Added
- `antigravity-skills-manager` skill — browse, search, install, and list catalog skills from inside an Antigravity session. (Contributed via #9.)
- `skills_cli.py`, a dependency-free Python entrypoint covering the same four operations, packaged at the root of the published tarball. It resolves its destination exactly as `ag-skills` does (`AG_SKILLS_DIR`, else `~/.gemini/antigravity/skills`), replaces an existing install rather than merging into it, and exits non-zero when files could not be retrieved.
- `plugin.json` manifest exposing the `/skills-manager` and `/skills` commands. The `agy plugin install` path is marked experimental — it has not yet been verified end-to-end against a released `agy` CLI.
- Python test suite (`npm run test:python`), wired into CI alongside the Node suite.

### Fixed
- Replaced the retired `claude-3-5-sonnet-20241022` model id in the two AI-review skills with `claude-sonnet-4-6`; the retired id had not been served since 28 October 2025. (Contributed via #10.)
- Replaced the never-valid `claude-4-sonnet` and `claude-4-haiku` ids in `agent-orchestration-multi-agent-optimize` with `claude-sonnet-4-6` and `claude-haiku-4-5`, and corrected the accompanying per-1K input prices.
- `build-catalog` normalizes path separators and `check-catalog-drift` tolerates CRLF, so the catalog gate no longer reports false drift for contributors on Windows.
- `skills-manager` instructions now state where `skills_cli.py` actually lives — installing the skill copies only `SKILL.md` — invoke `python3` rather than `python`, and describe the real install destination when `AG_SKILLS_DIR` is set.

## [1.2.0] - 2026-06-21

### Added
- `article-illustrations` skill — generates hand-drawn 16:9 article illustrations in the Grav whiteboard-sketch style, turning article concepts into memorable visuals with a recurring floating character, sparse annotations, and absurd metaphors. (Contributed via #8.)

## [1.1.0] - 2026-06-14

### Added
- `search`, `doctor`, and `stats` commands now reach `npx` users (the initial `1.0.0` build shipped without them).
- `install --force` to overwrite already-installed skills.
- `AG_SKILLS_DIR` environment variable to override the install destination for `install`/`installed`/`update`/`doctor` (expands a leading `~`; `doctor` reports the resolved override).
- `node:test` suite covering the CLI, skill parsing, catalog generation, and the drift guard (`npm test`), wired into CI.
- `lib/skill-schema.js` as the single source of frontmatter field rules.
- `scripts/check-catalog-drift.js` (`npm run check:catalog`) — fails if the committed catalog artifacts are stale; runs in CI.
- Validator now checks that backticked referenced files (`resources/`, `references/`, `assets/`, `scripts/`, `examples/`) exist; illustrative paths inside fenced code blocks are ignored.
- `SECURITY.md` private vulnerability disclosure channel.
- This `CHANGELOG.md`.

### Changed
- `install` skips already-installed skills by default (use `--force` to overwrite) and prints an honest installed/skipped/failed summary; it now exits non-zero on any failure.
- `update` exits non-zero on real failures (no installation found, invalid name, not installed).
- `installed` labels its output as an `AG_SKILLS_DIR override` when that environment variable is set.
- Search scoring now also matches the catalog `triggers` field.
- Corrupt `bundles.json`/`aliases.json` now produce an explicit warning instead of degrading silently.
- `detectCategory` no longer treats a generic "compliance" mention as `security` (re-categorized 5 skills).
- `--write-baseline` now requires an explicit `--yes` and prints what it would grandfather.
- CI runs `npm test`, `STRICT=1 npm run validate:skills`, and `npm run check:catalog` (with npm dependency caching).

### Fixed
- `listSkillIds`/`readSkill` no longer crash on a skill directory missing `SKILL.md`; `build-catalog` surfaces frontmatter parse warnings instead of swallowing them.
- Removed all dangling helper-file references (including `examples/`) across the skill corpus and pruned the empty resource/example headings left behind.
- `normalize-frontmatter` deduplicates metadata at token granularity (no duplicates for comma-containing values); `validate-skills` and `normalize-frontmatter` now share a single frontmatter field-set.
- Removed dead code: the `parseInlineList`/`stripQuotes` exports and the unreachable `name !== id` alias branch.

[Unreleased]: https://github.com/rmyndharis/antigravity-skills/compare/v2.0.1...HEAD
[2.0.1]: https://github.com/rmyndharis/antigravity-skills/releases/tag/v2.0.1
[2.0.0]: https://github.com/rmyndharis/antigravity-skills/releases/tag/v2.0.0
[1.3.1]: https://github.com/rmyndharis/antigravity-skills/releases/tag/v1.3.1
[1.3.0]: https://github.com/rmyndharis/antigravity-skills/releases/tag/v1.3.0
[1.2.0]: https://github.com/rmyndharis/antigravity-skills/releases/tag/v1.2.0
[1.1.0]: https://github.com/rmyndharis/antigravity-skills/releases/tag/v1.1.0
