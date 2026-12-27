#!/usr/bin/env node
import { addDaysToDayKey, analyze, parseLocalDateBound, resolveTimeZone, toDayKey } from "./analyzer.mjs";
import { formatCsv, formatJson, formatMarkdown, formatText } from "./formatters.mjs";

function printHelp() {
  console.log(`Skill Savings & Transcript Auditor v2.0.0
Usage: node scripts/report.mjs [options]

Date presets (local timezone unless --tz is set):
  --today              Today only
  --yesterday          Yesterday only
  --week               Last 7 days including today
  --month              Last 30 days including today
  --days <N>           Rolling last N * 24h
  --since <YYYY-MM-DD> Start date (local midnight) or ISO timestamp
  --until <YYYY-MM-DD> End date (local 23:59:59.999) or ISO timestamp
  --tz <IANA>          Timezone override (e.g. UTC, Europe/Kyiv)

Filters & diagnostics:
  --chat <id>          Single conversation ID
  --model <substr>     Filter by model name substring
  --project <substr>   Filter by project name substring
  --top <N>            Top N projects to display (default: 15)
  --audit              Include baseline, noisy tools, cache spikes, /compact & bloat stats
  --compare <date>     A/B comparison before vs after YYYY-MM-DD

Output formats:
  --json               JSON output
  --md                 GitHub-flavored Markdown report
  --csv [mode]         CSV export: days (default), projects, skills, models

Paths & config:
  --dir <path>         Brain directory override (comma-separated allowed; env AGY_BRAIN_DIR)
  --config <path>      Optional JSON config override (pricing, projectRoots, mcpSkillAliases)
  -h, --help           Show this help message`);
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

const topRaw = argVal("--top");
const topN = topRaw && !Number.isNaN(Number(topRaw)) ? Math.max(1, Number(topRaw)) : 15;
const showAudit = hasFlag("--audit");
const compare = argVal("--compare");
const asJson = hasFlag("--json");
const asMd = hasFlag("--md");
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
