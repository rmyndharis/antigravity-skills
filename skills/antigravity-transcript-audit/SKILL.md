---
name: antigravity-transcript-audit
description: Use when you need to audit Google Antigravity transcript.jsonl logs for token usage, batched tool round-trips, conservative USD savings, before/after A/B comparisons, or context bloat diagnostics.
---

# Antigravity Transcript Audit

Run a read-only, zero-dependency Node.js audit of local Google Antigravity `transcript.jsonl` session logs. It measures real tool usage, identifies context bloat and cache-miss spikes, compares before/after periods, and estimates API-equivalent savings using a conservative cached-rate model.

## Use this skill when

- Checking how many tokens, rounds, or estimated API USD were spent or saved today, yesterday, this week, or in a custom date range.
- Auditing context bloat (`>150k` / `>200k` / `>300k` turns), duplicate `read_file` calls, top noisy tool outputs, cache-miss spikes, or `/compact` opportunities.
- Comparing efficiency before vs after adopting a skill, rule, or MCP optimizer (`--compare YYYY-MM-DD`).
- Exporting usage tables as JSON, GitHub-flavored Markdown, or CSV.

## Do not use this skill when

- Monitoring live rolling rate limits, prompt credits, or remaining quota from the IDE loopback server.
- Auditing non-Antigravity agents (for example Claude Code or Cursor logs, where tools like `ccusage` are designed for their formats).
- Trying to actively compress tool outputs or block large reads at runtime (this skill is strictly read-only analysis).

## Instructions

1. Run the bundled script relative to this skill directory (requires Node.js 18+; zero npm dependencies):

```bash
node scripts/report.mjs --today
```

2. Use flags tailored to the user's request:
   - Date presets (local timezone by default): `--today`, `--yesterday`, `--week`, `--month`
   - Custom range: `--days N`, `--since YYYY-MM-DD`, `--until YYYY-MM-DD`, `--tz <IANA>`
   - Filters: `--chat <conversationId>`, `--model <substr>`, `--project <substr>`, `--top N`
   - Diagnostics: `--audit` (baseline breakdown, top 5 noisy tool outputs, cache-miss spikes, `/compact` opportunity, duplicate/sequential reads, bloated chats, daily trend)
   - A/B comparison: `--compare YYYY-MM-DD` (before vs after deltas)
   - Output formats: `--json`, `--md`, `--csv [days|projects|skills|models]`
   - Custom paths/config: `--dir <path>` (or `AGY_BRAIN_DIR`), `--config <path>` (merges with `~/.gemini/config/skill-savings-config.json` when present)

3. Report the exact numbers from the output and state clearly that:
   - USD values are estimated API-equivalent reference prices (loaded from [defaults.json](config/defaults.json)), not an invoice.
   - Avoided context rounds are priced conservatively at the **cached** input rate to avoid inflating estimates.
   - Date presets follow the local timezone unless `--tz` is specified.

## Safety

- Strictly read-only: reads `transcript.jsonl` files, checks nearby `.git` markers for project naming, and optionally calls `statSync` on referenced files (`<= 5 MB`) for outline/skeleton compression estimates.
- Makes zero network requests, spawns zero shell commands, installs zero packages, and registers zero runtime hooks.
- Never modifies transcripts or configuration files.
- Source repository: `https://github.com/ProstoAndriuha/skill-savings-tracker` (MIT, see [LICENSE](LICENSE)).
