---
name: antigravity-transcript-audit
description: Use when you need to audit Google Antigravity transcript.jsonl logs and local setup for token usage, batched tool round-trips, conservative USD savings, A/B comparisons, baseline prompt budget, prompt cache drop causes, hooks audit, or transcript redaction.
---

# Antigravity Transcript Audit

Run a read-only, zero-dependency Node.js audit of local Google Antigravity `transcript.jsonl` session logs and installed configuration. It measures tool usage, identifies context bloat and prompt cache drop causes, audits baseline prompt tax and hooks, sanitizes transcripts, and estimates API-equivalent savings using a conservative cached-rate model.

## Use this skill when

- Checking how many tokens, rounds, or estimated API USD were spent or saved today, yesterday, this week, or in a custom date range.
- Auditing context bloat (`>150k` / `>200k` / `>300k` turns), duplicate `read_file` calls, noisy tool outputs, or `/compact` opportunities (`--audit`).
- Measuring baseline per-turn token tax from enabled rules, skill metadata, and MCP tool schemas (`--budget`).
- Diagnosing prompt cache drops by root cause (`model-switch`, `ttl-idle-gap`, `media-after-150k`, `system-or-hook-mutation`) and extra USD wasted (`--cache-doctor`).
- Auditing `hooks.json` files across plugins for missing scripts, wildcard hot-event matchers, high timeouts, and duplicate hooks (`--hooks`).
- Redacting secrets, emails, non-loopback IPs, and home paths from a `transcript.jsonl` before sharing (`--redact`).
- Comparing efficiency before vs after adopting a skill, rule, or MCP optimizer (`--compare YYYY-MM-DD`).

## Do not use this skill when

- Monitoring live rolling rate limits, prompt credits, or remaining quota from the IDE loopback server.
- Auditing non-Antigravity agents (for example Claude Code or Cursor logs, where tools like `ccusage` are designed for their formats).
- Trying to actively compress tool outputs or block large reads at runtime (this skill is strictly read-only analysis).

## Instructions

1. Run the bundled script relative to this skill directory (requires Node.js 18+; zero npm dependencies):

```bash
node scripts/report.mjs --today
```

2. Choose the mode and flags tailored to the user's request:
   - Default savings report: `--today`, `--yesterday`, `--week`, `--month`, `--days N`, `--since YYYY-MM-DD`, `--until YYYY-MM-DD`, `--tz <IANA>`
   - Filters: `--chat <conversationId>`, `--model <substr>`, `--project <substr>`, `--top N`
   - Bloat diagnostics: `--audit` (baseline breakdown, top 5 noisy tool outputs, cache-miss spikes, `/compact` opportunity, duplicate/sequential reads, bloated chats, daily trend)
   - A/B comparison: `--compare YYYY-MM-DD` (before vs after deltas)
   - Setup & cache audits: `--budget`, `--cache-doctor` (optional `--ttl-min N`), `--hooks`
   - Safe redaction: `--redact <chatId|file>` (prints to `stdout` by default; writes to disk only with explicit `--out <file>`)
   - Output formats: `--json`, `--md`, `--csv [days|projects|skills|models]` (CSV applies to default report)
   - Path/config overrides: `--dir <path>` (or `AGY_BRAIN_DIR`), `--config <path>`, `--config-dir <path>`, `--mcp-dir <path>`

3. Report the exact numbers from the output and state clearly that:
   - USD values are estimated API-equivalent reference prices (loaded from [defaults.json](config/defaults.json)), not an invoice.
   - Avoided context rounds are priced conservatively at the **cached** input rate to avoid inflating estimates.
   - Date presets follow the local timezone unless `--tz` is specified.

## Safety

- Strictly read-only by default: reads `transcript.jsonl`, config/rule/skill/MCP metadata files, nearby `.git` markers for project naming, and optionally calls `statSync` on referenced files (`<= 5 MB`) for outline/skeleton compression estimates.
- `--redact` writes to `stdout` by default and writes to a file only when `--out <file>` is explicitly provided.
- Makes zero network requests, spawns zero shell commands, installs zero packages, and registers zero runtime hooks.
- Never modifies transcripts or configuration files.
- Source repository: `https://github.com/ProstoAndriuha/skill-savings-tracker` (MIT, see [LICENSE](LICENSE)).
