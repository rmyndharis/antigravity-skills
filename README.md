<div align="center">

# Antigravity Skill Vault

**307 curated Agent Skills for Google Antigravity, with a targeted npm CLI.**

Install only the skills your project needs by name, tag, or curated bundle, keeping agent context lean and avoiding irrelevant auto-activation.

[![npm version](https://img.shields.io/npm/v/@rmyndharis/antigravity-skills.svg?color=blue)](https://www.npmjs.com/package/@rmyndharis/antigravity-skills)
[![npm downloads](https://img.shields.io/npm/dm/@rmyndharis/antigravity-skills.svg)](https://www.npmjs.com/package/@rmyndharis/antigravity-skills)
[![Validate Skills](https://github.com/rmyndharis/antigravity-skills/actions/workflows/validate-skills.yml/badge.svg?branch=main)](https://github.com/rmyndharis/antigravity-skills/actions/workflows/validate-skills.yml)
[![Node.js >= 22](https://img.shields.io/badge/node-%E2%89%A5%2022-brightgreen.svg)](package.json)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![PRs welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](#contributing)
[![GitHub Sponsors](https://img.shields.io/badge/GitHub_Sponsors-sponsor-EA4AAA?logo=githubsponsors&logoColor=white)](https://github.com/sponsors/rmyndharis)

[Quick start](#quick-start) · [Catalog & bundles](#catalog-and-bundles) · [CLI reference](#cli-reference) · [Install locations](#install-locations) · [Adding skills](#adding-new-skills) · [Contributing](#contributing) · [Support](#support)

</div>

---

> **Install strategically:** Antigravity loads the metadata (`name` and `description`) of every installed skill at session start. More installed skills mean higher baseline token usage and more chances of irrelevant auto-activation. Prefer targeted installs by name, tag, or bundle rather than `--all`.

## Overview

**Antigravity Skill Vault** is a curated collection of **307 Agent Skills** for **Google Antigravity**, ported from [Claude Code Agents](https://github.com/wshobson/agents) and adapted to Antigravity's skill format. Each skill is a self-contained directory (`SKILL.md` plus optional `scripts/`, `references/`, `resources/`, `assets/`, or `examples/`) that teaches Antigravity how to handle a specific domain or workflow.

Three upstream component types are unified into a single Antigravity Skill layout:

- **Domain skills** (such as `k8s-manifest-generator`, `async-python-patterns`): focused technical playbooks and reference patterns.
- **Specialist agents** (such as `backend-architect`, `security-auditor`): structured review, architecture, and analysis workflows.
- **Commands and workflows** (such as `full-stack-orchestration-full-stack-feature`, `conductor-implement`): multi-step procedures.

When your request matches a skill's description, Antigravity activates it automatically:

- *"Help me design a REST API for a user service"* -> activates `api-design-principles` and `backend-architect`
- *"Scaffold a new FastAPI project"* -> activates `python-development-python-scaffold`
- *"Review this PR for security issues"* -> activates `security-scanning-security-hardening` or `security-auditor`
- *"Start a new feature track for login"* -> activates `conductor-new-track`

## Quick start

Run the published npm CLI from your workspace (requires Node.js 22+ and npm; cloning the repository is optional):

```bash
# 1. Search the catalog
npx @rmyndharis/antigravity-skills search kubernetes

# 2. Install a single skill into the current workspace
npx @rmyndharis/antigravity-skills install bash-pro

# 3. Or install a curated bundle (at most 10 skills each)
npx @rmyndharis/antigravity-skills install --bundle core-dev
```

### Optional: install the manager skill

If you want to search, install, list, and update vault skills directly from inside an Antigravity chat session:

```bash
npx @rmyndharis/antigravity-skills install antigravity-skills-manager
npx @rmyndharis/antigravity-skills doctor
npx @rmyndharis/antigravity-skills installed
```

Start a new Antigravity session, then invoke `/antigravity-skills-manager` followed by your request (for example `/antigravity-skills-manager search flutter`).

### Optional: install the CLI globally

To put the `ag-skills` binary on your `PATH`:

```bash
npm install --global @rmyndharis/antigravity-skills
ag-skills install antigravity-skills-manager
```

`npm install --global` installs the CLI executable only; it does not change where skills are installed. Pass `--global` to `ag-skills install` (or set `AG_SKILLS_DIR`) to target the global skill directory.

## Catalog and bundles

### Curated bundles

Bundles are hand-picked sets of at most 10 skills so you can cover a domain without bloating context:

| Bundle | Skills | Focus |
| ------ | ------ | ----- |
| `core-dev` | 10 | Language-agnostic development essentials: design, review, refactoring, debugging, testing, and Git. Add language skills with `--tag <language>`. |
| `security-core` | 9 | Security auditing, threat modeling, SAST, secrets, authentication, and secure coding. |
| `k8s-core` | 6 | Kubernetes architecture, manifests, Helm, security policies, GitOps, and service mesh. |
| `data-core` | 10 | Data engineering, SQL, migrations, Airflow, dbt, Spark, and PostgreSQL. |
| `ai-core` | 8 | LLM applications, RAG, embeddings, evaluation, vector databases, and ML engineering. |
| `ops-core` | 10 | Observability, SLOs, incident response, postmortems, deployment, and Terraform. |

### Categories

All 307 skills live flat under `skills/` and are indexed into 9 categories:

| Category | Skills | Examples |
| -------- | ------ | -------- |
| `development` | 113 | `python-pro`, `typescript-pro`, `rust-pro`, `golang-pro`, `fastapi-pro`, `nextjs-app-router-patterns` |
| `infrastructure` | 40 | `kubernetes-architect`, `helm-chart-scaffolding`, `terraform-module-library`, `gitops-workflow`, `cloud-architect` |
| `data-ai` | 36 | `data-engineer`, `spark-optimization`, `dbt-transformation-patterns`, `rag-implementation`, `prompt-engineering-patterns` |
| `business` | 31 | `business-analyst`, `customer-support`, `content-marketer`, `competitive-landscape`, `backtesting-frameworks` |
| `security` | 29 | `security-auditor`, `sast-configuration`, `security-scanning-security-hardening`, `threat-modeling-expert`, `auth-implementation-patterns` |
| `workflow` | 19 | `conductor-implement`, `antigravity-skills-manager`, `full-stack-orchestration-full-stack-feature`, `workflow-orchestration-patterns`, `changelog-automation` |
| `architecture` | 18 | `architecture-patterns`, `c4-architecture-c4-architecture`, `microservices-patterns`, `architecture-decision-records` |
| `testing` | 14 | `e2e-testing-patterns`, `tdd-workflows-tdd-cycle`, `unit-testing-test-generate`, `bats-testing-patterns` |
| `general` | 7 | `accessibility-compliance-accessibility-audit`, `article-illustrations`, `context-management-context-save` |

### Generated catalog artifacts

The repository ships generated discovery files kept in sync by `npm run build:catalog`:

- [CATALOG.md](CATALOG.md): human-readable full index
- [catalog.json](catalog.json): machine-readable index consumed by the CLI
- [bundles.json](bundles.json): curated bundles and common skills
- [aliases.json](aliases.json): 60 short names mapping to long skill IDs (for example `full-stack-feature` -> `full-stack-orchestration-full-stack-feature`)

## CLI reference

All commands run via `npx @rmyndharis/antigravity-skills <command>` (or `ag-skills <command>` when installed globally).

| Command | Description | Options |
| ------- | ----------- | ------- |
| `search <query...>` | Search skills by name, description, tags, and triggers | `-l, --limit <n>` (default `20`) |
| `list` | List all available skills in the vault | |
| `install [skill]` | Install a skill, alias, tag set, bundle, or all skills | `-g, --global`, `-t, --tag <tag>` (repeatable), `-b, --bundle <bundle>`, `-f, --force`, `-a, --all` |
| `installed` | List installed skills in the selected scope | `-g, --global` |
| `update [skill]` | Update one installed skill or all installed skills | `-g, --global` |
| `doctor` | Inspect install paths, overrides, legacy directories, and catalog metadata | |
| `stats` | Show catalog counts by category | |

### Common usage

```bash
# Search and browse
npx @rmyndharis/antigravity-skills search kubernetes
npx @rmyndharis/antigravity-skills list

# Install by name, alias, tag, or bundle
npx @rmyndharis/antigravity-skills install bash-pro
npx @rmyndharis/antigravity-skills install full-stack-feature
npx @rmyndharis/antigravity-skills install --tag python --tag kubernetes
npx @rmyndharis/antigravity-skills install --bundle core-dev

# Overwrite an existing skill (discards local edits)
npx @rmyndharis/antigravity-skills install bash-pro --force

# Install, list, or update globally
npx @rmyndharis/antigravity-skills install bash-pro --global
npx @rmyndharis/antigravity-skills installed --global
npx @rmyndharis/antigravity-skills update --global

# Update one skill or all installed skills in the workspace
npx @rmyndharis/antigravity-skills update bash-pro
npx @rmyndharis/antigravity-skills update

# Diagnostics
npx @rmyndharis/antigravity-skills doctor
npx @rmyndharis/antigravity-skills stats
```

Installing every skill (`install --all` / `install --all --global`) is supported for advanced setups, but not recommended for most projects because of token overhead.

### Overwrite and recovery behavior

- Ordinary `install` skips any skill directory that already exists.
- `update` and `install --force` replace each selected skill directory completely, removing files deleted upstream and discarding local edits. Back up custom modifications before running them.
- Each replacement is staged before the existing directory is moved. Copy failures leave the previous install untouched; activation failures attempt to restore it and report the retained backup path if restoration fails.
- Interrupted runs can leave a hidden `.<skill-id>.install-lock` and `.<skill-id>.install-*` recovery directory alongside the skill. Inspect and preserve any backup before cleaning up, and remove a stale lock only after confirming no installer is running.
- File or symlink destinations, source symlinks, and overlapping source/destination paths are rejected.

## Install locations

| Scope | Path | Notes |
| ----- | ---- | ----- |
| Workspace (CLI default) | `<workspace-root>/.agent/skills/` | Supported by Antigravity for backward compatibility; Antigravity's current default is `.agents/skills/` |
| Global (`--global`) | `~/.gemini/config/skills/` | Read by the Antigravity App, CLI, and IDE |
| Override (`AG_SKILLS_DIR`) | Value of `AG_SKILLS_DIR` (expands leading `~`) | Overrides workspace and `--global` for `install`, `installed`, `update`, and `doctor` |
| Legacy global (pre-2.0) | `~/.gemini/antigravity/skills/` | Read only by the standalone IDE; `doctor` reports it when present |

See the official [Antigravity skill locations](https://www.antigravity.google/docs/skills/) documentation for platform details.

```bash
# Install into Antigravity's current .agents/skills/ workspace convention
AG_SKILLS_DIR=.agents/skills npx @rmyndharis/antigravity-skills install bash-pro

# Inspect skills left in the pre-2.0 global directory
AG_SKILLS_DIR="$HOME/.gemini/antigravity/skills" npx @rmyndharis/antigravity-skills installed
```

### Running from a source checkout

To run unpublished changes from a local clone rather than the published npm package, install dependencies once and invoke `bin/cli.js` directly from your target workspace:

```bash
npm ci
node /absolute/path/to/antigravity-skills/bin/cli.js install antigravity-skills-manager
node /absolute/path/to/antigravity-skills/bin/cli.js installed
```

### Manual installation

If you prefer copying directories directly from a clone:

```bash
# Workspace
mkdir -p .agent/skills
cp -R /path/to/antigravity-skills/skills/<skill-name> .agent/skills/

# Global
mkdir -p ~/.gemini/config/skills
cp -R /path/to/antigravity-skills/skills/<skill-name> ~/.gemini/config/skills/
```

Restart your agent session after copying skills manually so Antigravity detects them.

### Antigravity plugin (experimental)

A dedicated plugin under `plugins/antigravity-skills-manager` packages only the `antigravity-skills-manager` skill so you can install it via `agy plugin install` (following the official [plugin installation instructions](https://www.antigravity.google/docs/plugins?tab=cli)):

```bash
git clone https://github.com/rmyndharis/antigravity-skills.git
agy plugin validate ./antigravity-skills/plugins/antigravity-skills-manager
agy plugin install ./antigravity-skills/plugins/antigravity-skills-manager
```

- **Do not package the repository root as a plugin.** Plugin skill discovery would pull in all 307 skills under `skills/`; the root intentionally has no `plugin.json`.
- **Verification baseline:** Local install, enable/disable, and manager commands (`/antigravity-skills-manager search ...`, `install ...`, `list installed skills`) were verified in the Antigravity app on macOS with `agy 1.3.3` against a checkout-packed npm CLI. Node.js and npm must still be available because the manager invokes the npm CLI.
- **Known `agy 1.3.3` quirk:** `agy plugin list --json` lists imported plugins without component names or enabled state; inspect activation in the app's Customizations view.

## Repository structure

```text
antigravity-skills/
├─ bin/cli.js                         # `ag-skills` CLI entrypoint
├─ lib/                               # installer transaction logic, schema, and skill utilities
├─ skills/<skill-id>/                 # 307 skill directories (each with SKILL.md)
├─ plugins/antigravity-skills-manager/# dedicated plugin containing only the manager skill
├─ scripts/                           # catalog builder, plugin sync, validator, drift checker
├─ tests/                             # Node (`node:test`) and Python (`unittest`) test suites
├─ catalog.json                       # generated machine-readable skill index
├─ CATALOG.md                         # generated human-readable skill index
├─ bundles.json                       # curated bundles and common skills
├─ aliases.json                       # short aliases for long skill IDs
└─ validation-baseline.json           # intentionally empty soft-violation baseline
```

## Adding new skills

1. Create a folder at `skills/<skill-name>/`.
2. Add `SKILL.md` (required) and any optional `scripts/`, `references/`, `resources/`, `assets/`, or `examples/` files.
3. Regenerate catalog artifacts (`npm run build:catalog`) and verify with `npm run prepublishOnly`.

### Scope and authoring rules

- **Self-contained and reusable:** Skills must work with files in their own directory and publicly available tools. Skills requiring unpublished software, machine-specific paths, or primarily promoting a project are not accepted.
- **Concise entrypoints:** Keep `SKILL.md` short and move long examples into `resources/` or `examples/`.
- **Narrow descriptions:** Describe when to use the skill (for example `"Use when you need to ..."`) and include a `"Do not use"` section to prevent over-activation. Strict validation enforces the 64-character folder-name limit and rejects descriptions opening with `"You are"`, requests for `"PROACTIVELY"` activation, and Claude Code-only syntax such as `$ARGUMENTS`, Task tool steps, or `[Extended thinking:]` notes.
- **Safety notes:** Add a `## Safety` section for skills that propose terminal or infrastructure changes.
- **Verified helper paths:** Every path referencing `resources/`, `references/`, `assets/`, `scripts/`, or `examples/` in Markdown (outside fenced code blocks) is checked for existence and must be relative to the skill directory.
- **Manager skill sync:** Edit the canonical copy at `skills/antigravity-skills-manager/SKILL.md`; `npm run build:catalog` mirrors it into `plugins/antigravity-skills-manager/skills/antigravity-skills-manager/SKILL.md`, and `npm run check:catalog` verifies sync without modifying files.
- **Empty baseline:** `validation-baseline.json` is intentionally empty. Avoid refreshing it (`node scripts/validate-skills.js --write-baseline --yes`), which grandfathers and silences current soft violations; without `--yes` the command only previews what it would record.

### `SKILL.md` template

```markdown
---
name: <skill-name>
description: <one sentence describing when to use this skill>
---

# <Skill Title>

## Use this skill when
- ...

## Do not use this skill when
- ...

## Instructions
1. ...
2. ...
```

## Development

Install Node dependencies and Python test dependencies before running the full validation gate:

```bash
npm ci                                        # install Node dependencies
python3 -m venv .venv && . .venv/bin/activate # activate Python venv (Windows: .venv\Scripts\Activate.ps1)
python3 -m pip install -r requirements-test-assets.txt

npm run build:catalog                         # regenerate catalog.json, CATALOG.md, and plugin copy
npm test                                      # run Node unit and CLI integration tests
npm run test:python                           # run Python schema and skill-helper asset tests
npm run test:assets                           # run only skill-helper asset tests
npm run validate:skills                       # run strict skill validation (matches CI)
npm run check:catalog                         # verify catalog and manager plugin are in sync
npm run prepublishOnly                        # run the complete local gate (same checks as CI)
```

CI runs `npm test`, `npm run test:python`, `npm run validate:skills`, and `npm run check:catalog` on Node 22 and 24.

## Contributing

Contributions are welcome: new skills, fixes, and documentation improvements.

1. Fork the repository and branch from `main`.
2. Add or update skills following [Adding new skills](#adding-new-skills).
3. Run `npm run build:catalog` so `catalog.json`, `CATALOG.md`, and the manager plugin stay synchronized.
4. Run `npm run prepublishOnly` and confirm every check passes.
5. Open a pull request describing the skill or change and how you verified it.

## Security

See [SECURITY.md](SECURITY.md) for safety expectations when authoring skills that touch terminals or infrastructure, and for private vulnerability reporting.

## Support

If this vault saves you time, you can support its maintenance via [GitHub Sponsors](https://github.com/sponsors/rmyndharis).

[![Sponsor on GitHub](https://img.shields.io/badge/Sponsor_on_GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white)](https://github.com/sponsors/rmyndharis)

## License

[MIT](LICENSE) © Yudhi Armyndharis.

Original skill content © [Claude Code Agents](https://github.com/wshobson/agents), ported to Antigravity Skills.

<div align="center">
<sub>Curated Agent Skills for <a href="https://www.antigravity.google/">Google Antigravity</a>.</sub>
</div>
