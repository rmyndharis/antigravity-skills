#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { addDaysToDayKey, analyze, parseLocalDateBound, resolveTimeZone, toDayKey } from "./analyzer.mjs";
import { analyzeBudget } from "./budget.mjs";
import { analyzeCacheDoctor } from "./cache-doctor.mjs";
import {
  formatBudgetMarkdown,
  formatBudgetText,
  formatCacheDoctorMarkdown,
  formatCacheDoctorText,
  formatCsv,
  formatHooksMarkdown,
  formatHooksText,
  formatJson,
  formatMarkdown,
  formatText,
} from "./formatters.mjs";
import { analyzeHooks } from "./hooks-audit.mjs";
import { redactTranscript } from "./redact.mjs";

function printHelp() {
  console.log(`Skill Savings & Transcript Auditor v2.1.0
Usage: node scripts/report.mjs [options]

Modes:
  (default)              Transcript token, round-trip, and skill savings report
  --budget               Audit baseline prompt token tax (rules, skill index, MCP schemas)
  --cache-doctor         Diagnose prompt cache drops (model switch, TTL, media >150k, hooks)
  --hooks                Audit installed hooks.json files (missing scripts, hot wildcards, duplicates)
  --redact <id|file>     Sanitize a transcript.jsonl (secrets, emails, IPs, home paths) to stdout
  --out <file>           Optional output file for --redact (writes only when explicitly provided)

Date presets (local timezone unless --tz is set):
  --today                Today only
  --yesterday            Yesterday only
  --week                 Last 7 days including today
  --month                Last 30 days including today
  --days <N>             Rolling last N * 24h
  --since <YYYY-MM-DD>   Start date (local midnight) or ISO timestamp
  --until <YYYY-MM-DD>   End date (local 23:59:59.999) or ISO timestamp
  --tz <IANA>            Timezone override (e.g. UTC, Europe/Kyiv)

Filters & diagnostics:
  --chat <id>            Single conversation ID
  --model <substr>       Filter by model name substring (or pricing tier for --budget)
  --project <substr>     Filter by project name substring
  --top <N>              Top N rows to display (default: 15)
  --audit                Include baseline, noisy tools, cache spikes, /compact & bloat stats
  --compare <date>       A/B comparison before vs after YYYY-MM-DD
  --ttl-min <N>          Idle gap threshold in minutes for --cache-doctor (default: 5)

Output formats:
  --json                 JSON output
  --md                   GitHub-flavored Markdown report
  --csv [mode]           CSV export (default report): days (default), projects, skills, models

Paths & config:
  --dir <path>           Brain directory override (comma-separated allowed; env AGY_BRAIN_DIR)
  --config <path>        Optional JSON config override (pricing, projectRoots, mcpSkillAliases)
  --config-dir <path>    Antigravity config dir override for --budget / --hooks (default: ~/.gemini/config)
  --mcp-dir <path>       Antigravity MCP schemas dir override for --budget (default: ~/.gemini/antigravity/mcp)
  -h, --help             Show this help message`);
}

const argv = process.argv.slice(2);
if (argv.includes("-h") || argv.includes("--help")) {
  printHelp();
  process.exit(0);
}

const hasFlag = (name) => argv.includes(name);
const argVal = (name) => {
  const eqPrefix = `${name}=`;
  const eqIdx = argv.findIndex((a) => a.startsWith(eqPrefix));
  if (eqIdx !== -1) return argv[eqIdx].slice(eqPrefix.length);
  const i = argv.indexOf(name);
  return i !== -1 && i + 1 < argv.length && !argv[i + 1].startsWith("-") ? argv[i + 1] : null;
};

const topRaw = argVal("--top");
const topN = topRaw && !Number.isNaN(Number(topRaw)) ? Math.max(1, Number(topRaw)) : 15;
const asJson = hasFlag("--json");
const asMd = hasFlag("--md");

// Mode 1: --redact <chatId|file>
const redactTarget = argVal("--redact");
if (redactTarget || hasFlag("--redact")) {
  try {
    const res = redactTranscript(redactTarget, { dirs: argVal("--dir") });
    const outFile = argVal("--out");
    if (outFile) {
      const resolved = path.resolve(outFile);
      fs.mkdirSync(path.dirname(resolved), { recursive: true });
      fs.writeFileSync(resolved, res.content, "utf8");
      if (asJson) {
        console.log(formatJson({ ...res, content: undefined, outFile: resolved }));
      } else {
        console.log(
          `Redacted ${res.meta.lines} lines -> ${resolved} (total: ${res.redactions.total}; secrets: ${res.redactions.secrets}, emails: ${res.redactions.emails}, ips: ${res.redactions.ips}, homePaths: ${res.redactions.homePaths})`
        );
      }
    } else if (asJson) {
      console.log(formatJson(res));
    } else {
      process.stdout.write(res.content);
      process.stderr.write(
        `[redact] ${res.meta.lines} lines sanitized (total: ${res.redactions.total}; secrets: ${res.redactions.secrets}, emails: ${res.redactions.emails}, ips: ${res.redactions.ips}, homePaths: ${res.redactions.homePaths})\n`
      );
    }
    process.exit(0);
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}

// Mode 2: --budget
if (hasFlag("--budget")) {
  const res = analyzeBudget({
    configPath: argVal("--config"),
    configDir: argVal("--config-dir"),
    mcpDir: argVal("--mcp-dir"),
    model: argVal("--model"),
  });
  if (asJson) console.log(formatJson(res));
  else if (asMd) console.log(formatBudgetMarkdown(res, { topN }));
  else console.log(formatBudgetText(res, { topN }));
  process.exit(0);
}

// Mode 3: --hooks
if (hasFlag("--hooks")) {
  const res = analyzeHooks({
    configDir: argVal("--config-dir"),
  });
  if (asJson) console.log(formatJson(res));
  else if (asMd) console.log(formatHooksMarkdown(res));
  else console.log(formatHooksText(res));
  process.exit(0);
}

const tz = resolveTimeZone(argVal("--tz"));
const todayKey = toDayKey(Date.now(), tz);

let since = argVal("--since");
let until = argVal("--until");
let sinceMs = null;
let untilMs = null;
let periodLabel = "all time";

if (hasFlag("--today")) {
  since = todayKey;
  until = todayKey;
  periodLabel = `today (${todayKey})`;
} else if (hasFlag("--yesterday")) {
  const yKey = addDaysToDayKey(todayKey, -1);
  since = yKey;
  until = yKey;
  periodLabel = `yesterday (${yKey})`;
} else if (hasFlag("--week")) {
  since = addDaysToDayKey(todayKey, -6);
  until = todayKey;
  periodLabel = `last 7d (${since}..${until})`;
} else if (hasFlag("--month")) {
  since = addDaysToDayKey(todayKey, -29);
  until = todayKey;
  periodLabel = `last 30d (${since}..${until})`;
} else if (since || until) {
  const parts = [];
  if (since) parts.push(`since ${since}`);
  if (until) parts.push(`until ${until}`);
  periodLabel = parts.join(", ");
} else if (argVal("--days")) {
  const days = Number(argVal("--days"));
  if (!Number.isNaN(days) && days > 0) {
    sinceMs = Date.now() - days * 86_400_000;
    periodLabel = `last ${days}d`;
  }
}

if (sinceMs === null && since) sinceMs = parseLocalDateBound(since, false, tz);
if (untilMs === null && until) untilMs = parseLocalDateBound(until, true, tz);

// Mode 4: --cache-doctor
if (hasFlag("--cache-doctor")) {
  const ttlMin = Number(argVal("--ttl-min"));
  const res = analyzeCacheDoctor({
    since,
    until,
    sinceMs,
    untilMs,
    tz,
    periodLabel,
    chat: argVal("--chat"),
    model: argVal("--model"),
    project: argVal("--project"),
    dirs: argVal("--dir"),
    configPath: argVal("--config"),
    ttlGapMs: !Number.isNaN(ttlMin) && ttlMin > 0 ? ttlMin * 60_000 : undefined,
  });
  if (res.meta.brainDirs.length === 0) {
    console.log("No Antigravity brain transcript directories found.");
    process.exit(0);
  }
  if (asJson) console.log(formatJson(res));
  else if (asMd) console.log(formatCacheDoctorMarkdown(res));
  else console.log(formatCacheDoctorText(res));
  process.exit(0);
}

// Default mode: savings & transcript audit
const showAudit = hasFlag("--audit");
const compare = argVal("--compare");
const csvEq = argv.find((a) => a.startsWith("--csv="));
const csvMode = csvEq ? csvEq.slice(6) : (hasFlag("--csv") ? (argVal("--csv") || "days") : null);

const result = analyze({
  since,
  until,
  sinceMs,
  untilMs,
  tz,
  periodLabel,
  chat: argVal("--chat"),
  model: argVal("--model"),
  project: argVal("--project"),
  compare,
  dirs: argVal("--dir"),
  configPath: argVal("--config"),
});

if (result.meta.brainDirs.length === 0) {
  console.log("No Antigravity brain transcript directories found.");
  process.exit(0);
}

if (asJson) {
  console.log(formatJson(result));
} else if (asMd) {
  console.log(formatMarkdown(result, { topN }));
} else if (csvMode) {
  console.log(formatCsv(result, csvMode));
} else {
  console.log(formatText(result, { topN, showAudit }));
}
