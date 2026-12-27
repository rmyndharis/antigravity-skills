import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULTS_PATH = path.resolve(__dirname, "..", "config", "defaults.json");
const USER_CONFIG_PATH = path.join(os.homedir(), ".gemini", "config", "skill-savings-config.json");
const MAX_STAT_BYTES = 5 * 1024 * 1024;
const BASELINE_TOOLS = new Set(["read_file", "run_command", "edit_file", "write_file"]);
const CM_PROTECT_RE = /\[context-mode protection:[^\]]*\][^(]*\(([\d.]+)\s*(KB|MB|B)\)/i;
export const VERSION = "2.1.0";

export function loadConfig(configPath = null) {
  const defaults = JSON.parse(fs.readFileSync(DEFAULTS_PATH, "utf8"));
  const overrideFile = configPath || (fs.existsSync(USER_CONFIG_PATH) ? USER_CONFIG_PATH : null);
  let user = {};
  if (overrideFile && fs.existsSync(overrideFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(overrideFile, "utf8"));
      if (parsed && typeof parsed === "object") user = parsed;
    } catch {
      // Ignore malformed user override and keep defaults.
    }
  }
  return {
    pricing: { ...defaults.pricing, ...(user.pricing || {}) },
    projectRoots: Array.isArray(user.projectRoots) ? user.projectRoots : defaults.projectRoots,
    mcpSkillAliases: { ...defaults.mcpSkillAliases, ...(user.mcpSkillAliases || {}) },
  };
}

export function resolveTimeZone(tz) {
  const candidate = tz || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: candidate });
    return candidate;
  } catch {
    return "UTC";
  }
}

export function toDayKey(msOrIso, tz) {
  const ms = typeof msOrIso === "number" ? msOrIso : Date.parse(msOrIso);
  if (!Number.isFinite(ms)) return "unknown";
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: resolveTimeZone(tz),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function wallClockToMs(y, m, d, h, min, s, ms, tz) {
  const targetUtc = Date.UTC(y, m - 1, d, h, min, s, ms);
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const getOffset = (probe) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(probe)).map((x) => [x.type, Number(x.value)]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second, ms) - probe;
  };
  let ts = targetUtc - getOffset(targetUtc);
  ts = targetUtc - getOffset(ts);
  return ts;
}

export function parseLocalDateBound(str, endOfDay = false, tz = null) {
  if (!str) return null;
  const raw = String(str).trim();
  const match = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const zone = resolveTimeZone(tz);
    const [, y, m, d] = match;
    return endOfDay
      ? wallClockToMs(Number(y), Number(m), Number(d), 23, 59, 59, 999, zone)
      : wallClockToMs(Number(y), Number(m), Number(d), 0, 0, 0, 0, zone);
  }
  const parsed = Date.parse(raw);
  return Number.isNaN(parsed) ? null : parsed;
}

export function addDaysToDayKey(dayKey, deltaDays) {
  const [y, m, d] = dayKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function resolveBrainDirs(dirsOption = null) {
  const explicit = dirsOption || process.env.AGY_BRAIN_DIR || "";
  if (explicit) {
    const list = (Array.isArray(explicit) ? explicit : String(explicit).split(","))
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => (d.startsWith("~/") ? path.join(os.homedir(), d.slice(2)) : path.resolve(d)));
    return [...new Set(list)].filter((d) => fs.existsSync(d));
  }
  const home = os.homedir();
  const candidates = [
    path.join(home, ".gemini", "antigravity", "brain"),
    path.join(home, ".gemini", "antigravity-cli", "brain"),
  ];
  return candidates.filter((d) => fs.existsSync(d));
}

export function buildPricingMatcher(pricingMap) {
  const keys = Object.keys(pricingMap)
    .filter((k) => k !== "default")
    .sort((a, b) => b.length - a.length);
  const fallback = pricingMap.default || { input: 1.5, cached: 0.075, output: 7.5, cacheCreate: 1.875 };
  return function getPricing(model) {
    const m = String(model || "").toLowerCase();
    for (const key of keys) {
      if (m.includes(key.toLowerCase())) {
        const entry = pricingMap[key];
        return {
          tier: key,
          input: entry.input,
          cached: entry.cached,
          output: entry.output,
          cacheCreate: entry.cacheCreate ?? entry.input * 1.25,
        };
      }
    }
    return {
      tier: "default",
      input: fallback.input,
      cached: fallback.cached,
      output: fallback.output,
      cacheCreate: fallback.cacheCreate ?? fallback.input * 1.25,
    };
  };
}

export function usd(tokens, ratePer1M) {
  return (tokens / 1_000_000) * ratePer1M;
}

function parseMaybeJson(val) {
  if (typeof val !== "string") return val;
  let cur = val;
  for (let i = 0; i < 2; i++) {
    if (typeof cur !== "string") break;
    const t = cur.trim();
    if (!(t.startsWith("{") || t.startsWith("[") || t.startsWith('"'))) break;
    try {
      cur = JSON.parse(t);
    } catch {
      break;
    }
  }
  return cur;
}

function parseArgArray(val) {
  const p = parseMaybeJson(val);
  return Array.isArray(p) ? p : [];
}

export function unquoteStr(val) {
  const p = parseMaybeJson(val);
  return typeof p === "string" ? p.trim() : "";
}

function resolveTool(tc, mcpAliases) {
  const rawName = String(tc?.name || "");
  const args = tc?.args && typeof tc.args === "object" ? tc.args : {};

  if (rawName === "call_mcp_tool") {
    const srv = String(parseMaybeJson(args.ServerName) || "");
    const fn = String(parseMaybeJson(args.ToolName) || "");
    const inner = parseMaybeJson(args.Arguments);
    const innerArgs = inner && typeof inner === "object" ? inner : {};
    const mapped = mcpAliases[srv] || srv || "mcp";
    return { skill: mapped, tool: fn || rawName, args: innerArgs };
  }

  for (const [srv, skill] of Object.entries(mcpAliases)) {
    const prefix = `mcp_${srv}_`;
    if (rawName.startsWith(prefix)) {
      return { skill, tool: rawName.slice(prefix.length), args };
    }
  }
  if (rawName.startsWith("ctx_")) return { skill: "context-mode", tool: rawName, args };
  if (rawName.startsWith("token_saver_")) return { skill: "token-saver", tool: rawName, args };
  if (BASELINE_TOOLS.has(rawName)) return { skill: "baseline", tool: rawName, args };
  return null;
}

function countOps(skill, tool, args) {
  if (skill === "agy-fast") {
    if (tool === "batch_search") return parseArgArray(args.queries).length || 1;
    if (tool === "apply_edits") {
      const edits = parseArgArray(args.edits);
      if (!edits.length) return 1;
      const hunks = edits.reduce((sum, e) => sum + (Array.isArray(e?.hunks) ? e.hunks.length : 1), 0);
      return Math.max(edits.length, hunks);
    }
    if (tool === "run_checks") return parseArgArray(args.commands).length || 1;
    if (tool === "quick_outline") return parseArgArray(args.paths).length || 1;
    if (tool === "read_slices") {
      return (
        parseArgArray(args.outlines).length +
        parseArgArray(args.symbols).length +
        parseArgArray(args.slices).length +
        parseArgArray(args.lineRanges).length
      ) || 1;
    }
  }
  if (skill === "context-mode" && tool === "ctx_batch") {
    return (parseArgArray(args.commands).length + parseArgArray(args.queries).length) || 1;
  }
  return 1;
}

function isAbsoluteAnyPlatform(p) {
  return p.startsWith("/") || /^[A-Za-z]:\//.test(p);
}

function findGitRootName(rawPath, cache, homedir) {
  if (!rawPath || !rawPath.startsWith("/")) return null;
  let dir = rawPath;
  if (cache.has(dir)) return cache.get(dir);
  const visited = [];
  let found = null;
  try {
    const st = fs.statSync(dir);
    if (!st.isDirectory()) dir = path.dirname(dir);
  } catch {
    cache.set(rawPath, null);
    return null;
  }
  const normHome = path.resolve(homedir);
  for (let i = 0; i < 10; i++) {
    if (cache.has(dir)) {
      found = cache.get(dir);
      break;
    }
    visited.push(dir);
    if (fs.existsSync(path.join(dir, ".git"))) {
      found = path.basename(dir) || null;
      break;
    }
    const parent = path.dirname(dir);
    if (parent === dir || dir === normHome) break;
    dir = parent;
  }
  cache.set(rawPath, found);
  for (const v of visited) cache.set(v, found);
  return found;
}

export function projectFromPath(raw, options = {}) {
  const projectRoots = (options.projectRoots || [
    "Projects", "projects", "work", "dev", "repos", "src", "code", "workspace", "workspaces", "Desktop", "Documents",
  ]).map((r) => r.toLowerCase());
  const gitCache = options.gitCache || new Map();
  const homedir = (options.homedir || os.homedir()).replace(/\\/g, "/").replace(/\/+$/, "");

  const p = unquoteStr(raw).replace(/\\/g, "/");
  if (!isAbsoluteAnyPlatform(p)) return null;

  const scratchMatch = p.match(/\/\.gemini\/antigravity(?:-cli)?\/brain\/[^/]+\/scratch\/([^/]+)/);
  if (scratchMatch) return `(scratch:${scratchMatch[1]})`;
  if (/\/\.gemini\/antigravity(?:-cli)?\/brain\//.test(p)) return "(scratch)";
  if (p.includes("/.gemini/config/plugins/")) return "(plugins)";
  if (p.includes("/.gemini/config/skills/")) return "(skills)";

  const gitName = findGitRootName(p, gitCache, homedir);
  if (gitName) return gitName;

  let rel = null;
  if (homedir && (p === homedir || p.startsWith(homedir + "/"))) {
    rel = p.slice(homedir.length).replace(/^\/+/, "");
  } else {
    const homeRe = /^(?:\/home\/[^/]+|\/Users\/[^/]+|[A-Za-z]:\/Users\/[^/]+)(?:\/(.*))?$/;
    const hm = p.match(homeRe);
    if (hm) rel = (hm[1] || "").replace(/^\/+/, "");
  }

  if (rel !== null) {
    const segs = rel.split("/").filter(Boolean);
    if (segs.length >= 2 && projectRoots.includes(segs[0].toLowerCase())) {
      return segs[1];
    }
    if (segs.length >= 1) return `~/${segs[0]}`;
    return "(home)";
  }

  const segs = p.replace(/^[A-Za-z]:\//, "").split("/").filter(Boolean);
  if (segs.length >= 2 && projectRoots.includes(segs[0].toLowerCase())) return segs[1];
  return segs[0] || p;
}

export function detectProject(lines, projOpts) {
  const votes = new Map();
  let topCwd = null;
  for (const line of lines) {
    if (!line || !line.includes('"tool_calls"')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!Array.isArray(entry?.tool_calls)) continue;
    for (const tc of entry.tool_calls) {
      const args = tc?.args && typeof tc.args === "object" ? tc.args : {};
      const candidates = [
        [args.cwd, 3],
        [args.Path, 1],
        [args.path, 1],
      ];
      if (tc?.name === "call_mcp_tool") {
        const inner = parseMaybeJson(args.Arguments);
        if (inner && typeof inner === "object") {
          candidates.push([inner.cwd, 3], [inner.path, 1]);
        }
      }
      for (const [val, weight] of candidates) {
        const str = unquoteStr(val);
        if (weight === 3 && str && !topCwd) topCwd = str;
        const proj = projectFromPath(str, projOpts);
        if (proj) votes.set(proj, (votes.get(proj) || 0) + weight);
      }
    }
  }
  const project = votes.size ? [...votes.entries()].sort((a, b) => b[1] - a[1])[0][0] : "(unknown)";
  return { project, defaultCwd: topCwd };
}

function shortTarget(info) {
  const { tool, args } = info;
  if (tool === "run_command") {
    const cmd = unquoteStr(args.CommandLine || args.command || "").replace(/\s+/g, " ");
    return cmd ? `${tool}: ${cmd.slice(0, 40)}` : tool;
  }
  if (tool === "read_file" || tool === "edit_file" || tool === "write_file") {
    const fp = unquoteStr(args.Path || args.path || "").replace(/\\/g, "/");
    return fp ? `${tool}: ${path.basename(fp)}` : tool;
  }
  if (tool === "batch_search") {
    return `${tool}: ${parseArgArray(args.queries).length || 1} queries`;
  }
  if (tool === "quick_outline") {
    const paths = parseArgArray(args.paths);
    return `${tool}: ${paths.length === 1 ? path.basename(String(paths[0]).replace(/\\/g, "/")) : `${paths.length || 1} files`}`;
  }
  if (tool === "run_checks") {
    return `${tool}: ${parseArgArray(args.commands).length || 1} cmds`;
  }
  return tool;
}

function getFileSizeCached(fp, cwd, sizeCache) {
  if (!fp || typeof fp !== "string") return 0;
  const resolved = path.isAbsolute(fp) ? fp : (cwd ? path.resolve(cwd, fp) : "");
  if (!resolved) return 0;
  if (sizeCache.has(resolved)) return sizeCache.get(resolved);
  let bytes = 0;
  try {
    const st = fs.statSync(resolved);
    if (st.isFile() && st.size <= MAX_STAT_BYTES) bytes = st.size;
  } catch {
    bytes = 0;
  }
  sizeCache.set(resolved, bytes);
  return bytes;
}

function estimateCompressedTok(info, outputBytes, defaultCwd, sizeCache) {
  if (outputBytes <= 0) return 0;
  const cwd = unquoteStr(info.args.cwd) || defaultCwd || "";
  let rawBytes = 0;
  if (info.skill === "token-saver" && info.tool === "token_saver_skeleton") {
    const fp = unquoteStr(info.args.filePath || info.args.path || "");
    rawBytes = getFileSizeCached(fp, cwd, sizeCache);
  } else if (info.skill === "agy-fast" && info.tool === "quick_outline") {
    for (const p of parseArgArray(info.args.paths)) {
      rawBytes += getFileSizeCached(String(p || ""), cwd, sizeCache);
    }
  }
  if (rawBytes <= outputBytes) return 0;
  return Math.round((rawBytes - outputBytes) / 4);
}

function newCompareBucket() {
  return {
    chats: new Set(),
    turns: 0,
    inTok: 0,
    cacheTok: 0,
    outTok: 0,
    ctxTok: 0,
    spentUsd: 0,
    savedUsd: 0,
    agyFastCalls: 0,
    baselineCalls: 0,
    over150k: 0,
  };
}

function finalizeCompareBucket(b) {
  const ctx = b.inTok + b.cacheTok;
  const totalToolCalls = b.agyFastCalls + b.baselineCalls;
  const base = b.spentUsd + b.savedUsd;
  return {
    chats: b.chats.size,
    turns: b.turns,
    avgCtxTok: b.turns > 0 ? Math.round(b.ctxTok / b.turns) : 0,
    avgOutTok: b.turns > 0 ? Math.round(b.outTok / b.turns) : 0,
    cacheHitPct: ctx > 0 ? +((b.cacheTok / ctx) * 100).toFixed(1) : 0,
    spentUsd: b.spentUsd,
    spentPerTurn: b.turns > 0 ? b.spentUsd / b.turns : 0,
    savedUsd: b.savedUsd,
    savePct: base > 0 ? +((b.savedUsd / base) * 100).toFixed(1) : 0,
    agyFastCalls: b.agyFastCalls,
    baselineCalls: b.baselineCalls,
    fastSharePct: totalToolCalls > 0 ? +((b.agyFastCalls / totalToolCalls) * 100).toFixed(1) : 0,
    over150kPct: b.turns > 0 ? +((b.over150k / b.turns) * 100).toFixed(1) : 0,
  };
}

export function listTranscripts(brainDirs, filterChat) {
  const seen = new Map();
  for (const dir of brainDirs) {
    let entries;
    try {
      entries = fs.readdirSync(dir);
    } catch {
      continue;
    }
    for (const convId of entries) {
      if (filterChat && convId !== filterChat) continue;
      const txPath = path.join(dir, convId, ".system_generated", "logs", "transcript.jsonl");
      if (!fs.existsSync(txPath)) continue;
      let mtimeMs = 0;
      try {
        mtimeMs = fs.statSync(txPath).mtimeMs;
      } catch {
        continue;
      }
      const prev = seen.get(convId);
      if (!prev || mtimeMs > prev.mtimeMs) {
        seen.set(convId, { convId, txPath, mtimeMs });
      }
    }
  }
  return [...seen.values()];
}

export function analyze(options = {}) {
  const cfg = loadConfig(options.configPath || null);
  const getPricing = buildPricingMatcher(cfg.pricing);
  const tz = resolveTimeZone(options.tz);
  const brainDirs = resolveBrainDirs(options.dirs || null);
  const sinceMs = options.sinceMs ?? parseLocalDateBound(options.since, false, tz);
  const untilMs = options.untilMs ?? parseLocalDateBound(options.until, true, tz);
  const compareMs = options.compare ? parseLocalDateBound(options.compare, false, tz) : null;
  const filterChat = options.chat || null;
  const filterModel = options.model ? String(options.model).toLowerCase() : null;
  const filterProject = options.project ? String(options.project).toLowerCase() : null;

  const gitCache = new Map();
  const sizeCache = new Map();
  const projOpts = { projectRoots: cfg.projectRoots, gitCache };

  const bySkill = new Map();
  const byModel = new Map();
  const byProject = new Map();
  const byBaselineTool = new Map();
  const byNoisyTool = new Map();
  const byDay = new Map();
  const activeChats = new Set();
  const compareBuckets = compareMs ? { before: newCompareBucket(), after: newCompareBucket() } : null;

  const audit = {
    turns: 0,
    inTok: 0,
    cacheTok: 0,
    cacheCreateTok: 0,
    outTok: 0,
    over100k: 0,
    over150k: 0,
    over200k: 0,
    over300k: 0,
    dupReads: 0,
    dupReadBytes: 0,
    seqSameFileReads: 0,
    blockedBaselineCalls: 0,
    leanCtxNudges: 0,
    cacheMissSpikes: { count: 0, extraUsd: 0 },
    compactOpportunity: { turns: 0, excessTok: 0, estSavedUsd: 0 },
    cmEstAvoidCtxTok: 0,
    cmEstAvoidCtxUsd: 0,
    bloatedChats: [],
  };

  const getSkill = (name) => {
    let s = bySkill.get(name);
    if (!s) {
      s = {
        calls: 0, ops: 0, savedRounds: 0, outputBytes: 0,
        schemaTok: 0, protectTok: 0, compressTok: 0,
        avoidCtxTok: 0, savedUsdDirect: 0, savedUsdAvoidCtx: 0, savedUsdAvoidCtxUpper: 0,
      };
      bySkill.set(name, s);
    }
    return s;
  };

  const getModel = (name) => {
    const key = name || "unknown";
    let m = byModel.get(key);
    if (!m) {
      m = {
        turns: 0, inTok: 0, cacheTok: 0, cacheCreateTok: 0, outTok: 0, spentUsd: 0,
        savedRounds: 0, savedTokDirect: 0, avoidCtxTok: 0,
        savedUsdDirect: 0, savedUsdAvoidCtx: 0, savedUsdAvoidCtxUpper: 0,
      };
      byModel.set(key, m);
    }
    return m;
  };

  const getProject = (name) => {
    const key = name || "(unknown)";
    let pr = byProject.get(key);
    if (!pr) {
      pr = {
        chats: new Set(), turns: 0, savedRounds: 0, outputBytes: 0, spentUsd: 0,
        savedTokDirect: 0, avoidCtxTok: 0, savedUsdDirect: 0, savedUsdAvoidCtx: 0,
        baselineCalls: 0, agyFastCalls: 0, contextModeCalls: 0,
      };
      byProject.set(key, pr);
    }
    return pr;
  };

  const getDay = (dayKey) => {
    let dy = byDay.get(dayKey);
    if (!dy) {
      dy = { turns: 0, outTok: 0, inTok: 0, cacheTok: 0, spentUsd: 0, savedUsd: 0, fast: 0, base: 0, ctx: 0 };
      byDay.set(dayKey, dy);
    }
    return dy;
  };

  const transcripts = listTranscripts(brainDirs, filterChat);
  for (const { convId, txPath, mtimeMs } of transcripts) {
    if (sinceMs !== null && mtimeMs < sinceMs) continue;

    let txt;
    try {
      txt = fs.readFileSync(txPath, "utf8");
    } catch {
      continue;
    }

    const lines = txt.split("\n");
    const { project, defaultCwd } = detectProject(lines, projOpts);
    if (filterProject && !project.toLowerCase().includes(filterProject)) continue;

    const pr = getProject(project);
    const callQueue = [];
    const seenReads = new Set();
    const chatBlocks = [];
    let lastReadPath = null;
    let chatActiveTurns = 0;
    let chatMaxCtx = 0;
    let chatTokTotal = 0;
    let chatOutBytes = 0;
    let chatFast = 0;
    let chatBase = 0;
    let lastTurn = { model: "unknown", inTok: 0, cacheTok: 0, active: false, turnIdx: 0, ts: 0, day: "unknown", cmp: null };

    const inRange = (ts) => {
      if (sinceMs !== null && (!ts || ts < sinceMs)) return false;
      if (untilMs !== null && (!ts || ts > untilMs)) return false;
      return true;
    };

    for (const line of lines) {
      if (!line) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }

      const ts = entry?.created_at ? Date.parse(entry.created_at) : 0;
      const entryInRange = inRange(ts);

      if (entry?.type === "USER_INPUT") {
        callQueue.length = 0;
        lastReadPath = null;
        continue;
      }

      if (entry?.type === "SYSTEM_MESSAGE") {
        const msg = typeof entry.content === "string" ? entry.content : JSON.stringify(entry.content || "");
        if (entryInRange && (!filterModel || lastTurn.active) && msg.includes("[lean-ctx]")) {
          audit.leanCtxNudges += 1;
        }
        continue;
      }

      if (entry?.type === "PLANNER_RESPONSE") {
        // Prevent FIFO drift after aborted/interrupted turns.
        callQueue.length = 0;
        const model = entry.model || "unknown";
        const matchModel = !filterModel || model.toLowerCase().includes(filterModel);
        const active = Boolean(entryInRange && matchModel);
        const inTok = Number(entry.input_tokens) || 0;
        const cacheTok = Number(entry.cache_read_tokens) || 0;
        const cacheCreateTok = Number(entry.cache_creation_tokens) || 0;
        const outTok = Number(entry.output_tokens) || 0;
        const ctxTok = inTok + cacheTok + cacheCreateTok;
        const day = ts ? toDayKey(ts, tz) : "unknown";
        const cmp = compareBuckets && ts ? (ts < compareMs ? compareBuckets.before : compareBuckets.after) : null;

        lastTurn = { model, inTok, cacheTok, cacheCreateTok, active, turnIdx: chatActiveTurns, ts, day, cmp };

        if (active) {
          activeChats.add(convId);
          pr.chats.add(convId);
          chatActiveTurns += 1;
          chatTokTotal += ctxTok;
          if (ctxTok > chatMaxCtx) chatMaxCtx = ctxTok;

          audit.turns += 1;
          audit.inTok += inTok;
          audit.cacheTok += cacheTok;
          audit.cacheCreateTok += cacheCreateTok;
          audit.outTok += outTok;
          if (ctxTok > 100_000) audit.over100k += 1;
          if (ctxTok > 150_000) audit.over150k += 1;
          if (ctxTok > 200_000) audit.over200k += 1;
          if (ctxTok > 300_000) audit.over300k += 1;

          const p = getPricing(model);
          const turnUsd =
            usd(inTok, p.input) +
            usd(cacheTok, p.cached) +
            usd(cacheCreateTok, p.cacheCreate) +
            usd(outTok, p.output);

          if (inTok > 30_000 && cacheTok < inTok) {
            audit.cacheMissSpikes.count += 1;
            audit.cacheMissSpikes.extraUsd += usd(inTok, Math.max(0, p.input - p.cached));
          }
          if (ctxTok > 200_000) {
            const excess = ctxTok - 60_000;
            audit.compactOpportunity.turns += 1;
            audit.compactOpportunity.excessTok += excess;
            audit.compactOpportunity.estSavedUsd += usd(excess, p.cached);
          }

          const dy = getDay(day);
          dy.turns += 1;
          dy.outTok += outTok;
          dy.inTok += inTok;
          dy.cacheTok += cacheTok;
          dy.spentUsd += turnUsd;

          const m = getModel(model);
          m.turns += 1;
          m.inTok += inTok;
          m.cacheTok += cacheTok;
          m.cacheCreateTok += cacheCreateTok;
          m.outTok += outTok;
          m.spentUsd += turnUsd;

          pr.turns += 1;
          pr.spentUsd += turnUsd;

          if (cmp) {
            cmp.chats.add(convId);
            cmp.turns += 1;
            cmp.inTok += inTok;
            cmp.cacheTok += cacheTok;
            cmp.outTok += outTok;
            cmp.ctxTok += ctxTok;
            cmp.spentUsd += turnUsd;
            if (ctxTok > 150_000) cmp.over150k += 1;
          }
        }

        if (Array.isArray(entry.tool_calls)) {
          for (const tc of entry.tool_calls) {
            const info = resolveTool(tc, cfg.mcpSkillAliases);
            callQueue.push({ info, turn: lastTurn });
          }
        }
        continue;
      }

      if (entry?.type === "GENERIC" && callQueue.length > 0) {
        const { info, turn } = callQueue.shift();
        if (!turn.active) continue;

        const rawStr = typeof entry?.content === "string"
          ? entry.content
          : typeof entry?.error === "string"
            ? entry.error
            : "";
        const outputBytes = Buffer.byteLength(rawStr, "utf8");
        const p = getPricing(turn.model);
        const m = getModel(turn.model);
        const dy = getDay(turn.day);

        // context-mode PreToolUse read interception (no double-count into baseline).
        const errOrBody = (typeof entry?.error === "string" ? entry.error + "\n" : "") + rawStr;
        const cmMatch = errOrBody.match(CM_PROTECT_RE);
        if (cmMatch) {
          const val = Number(cmMatch[1]) || 0;
          const unit = cmMatch[2].toUpperCase();
          const estRawBytes = unit === "MB" ? Math.round(val * 1024 * 1024) : unit === "KB" ? Math.round(val * 1024) : Math.round(val);
          const savedTok = Math.round(Math.max(0, estRawBytes - outputBytes) / 4);
          const savedUsd = usd(savedTok, p.input);
          const s = getSkill("context-mode");
          s.calls += 1;
          s.ops += 1;
          s.outputBytes += outputBytes;
          s.protectTok += savedTok;
          s.savedUsdDirect += savedUsd;
          m.savedTokDirect += savedTok;
          m.savedUsdDirect += savedUsd;
          pr.outputBytes += outputBytes;
          pr.savedTokDirect += savedTok;
          pr.savedUsdDirect += savedUsd;
          pr.contextModeCalls += 1;
          dy.ctx += 1;
          dy.savedUsd += savedUsd;
          if (turn.cmp) turn.cmp.savedUsd += savedUsd;
          audit.blockedBaselineCalls += 1;
          chatBlocks.push({ turnIdx: turn.turnIdx, savedTok, cachedRate: p.cached });
          continue;
        }

        if (!info) continue;
        chatOutBytes += outputBytes;

        const noisyKey = shortTarget(info);
        const nt = byNoisyTool.get(noisyKey) || { key: noisyKey, calls: 0, bytes: 0 };
        nt.calls += 1;
        nt.bytes += outputBytes;
        byNoisyTool.set(noisyKey, nt);

        if (info.skill === "baseline") {
          const bt = byBaselineTool.get(info.tool) || { calls: 0, bytes: 0, errs: 0 };
          bt.calls += 1;
          bt.bytes += outputBytes;
          if (entry?.error) bt.errs += 1;
          byBaselineTool.set(info.tool, bt);
          chatBase += 1;
          dy.base += 1;
          if (turn.cmp) turn.cmp.baselineCalls += 1;

          if (info.tool === "read_file" && !entry?.error) {
            const rp = unquoteStr(info.args.Path || info.args.path || "");
            const rKey = `${rp}#${info.args.StartLine || ""}-${info.args.EndLine || ""}`;
            if (rp) {
              if (seenReads.has(rKey)) {
                audit.dupReads += 1;
                audit.dupReadBytes += outputBytes;
              } else {
                seenReads.add(rKey);
              }
              if (lastReadPath === rp) audit.seqSameFileReads += 1;
              lastReadPath = rp;
            }
          } else if (info.tool !== "read_file") {
            lastReadPath = null;
          }
        } else if (info.skill === "agy-fast") {
          chatFast += 1;
          dy.fast += 1;
          if (turn.cmp) turn.cmp.agyFastCalls += 1;
        } else if (info.skill === "context-mode") {
          dy.ctx += 1;
        }

        const ops = countOps(info.skill, info.tool, info.args);
        const savedRounds =
          info.skill === "agy-fast" || (info.skill === "context-mode" && info.tool === "ctx_batch")
            ? Math.max(0, ops - 1)
            : 0;
        const schemaTok = savedRounds * 350;
        const compressTok = estimateCompressedTok(info, outputBytes, defaultCwd, sizeCache);
        const directTok = schemaTok + compressTok;
        const avoidCtxTok = savedRounds * (turn.inTok + turn.cacheTok);
        const savedUsdDirect = usd(directTok, p.input);
        // Conservative cached-rate model for avoided extra turns.
        const savedUsdAvoidCtx = usd(avoidCtxTok, p.cached);
        const savedUsdAvoidCtxUpper = usd(savedRounds * turn.inTok, p.input) + usd(savedRounds * turn.cacheTok, p.cached);

        const s = getSkill(info.skill);
        s.calls += 1;
        s.ops += ops;
        s.savedRounds += savedRounds;
        s.outputBytes += outputBytes;
        s.schemaTok += schemaTok;
        s.compressTok += compressTok;
        s.avoidCtxTok += avoidCtxTok;
        s.savedUsdDirect += savedUsdDirect;
        s.savedUsdAvoidCtx += savedUsdAvoidCtx;
        s.savedUsdAvoidCtxUpper += savedUsdAvoidCtxUpper;

        m.savedRounds += savedRounds;
        m.savedTokDirect += directTok;
        m.avoidCtxTok += avoidCtxTok;
        m.savedUsdDirect += savedUsdDirect;
        m.savedUsdAvoidCtx += savedUsdAvoidCtx;
        m.savedUsdAvoidCtxUpper += savedUsdAvoidCtxUpper;

        pr.savedRounds += savedRounds;
        pr.outputBytes += outputBytes;
        pr.savedTokDirect += directTok;
        pr.avoidCtxTok += avoidCtxTok;
        pr.savedUsdDirect += savedUsdDirect;
        pr.savedUsdAvoidCtx += savedUsdAvoidCtx;
        if (info.skill === "baseline") pr.baselineCalls += 1;
        if (info.skill === "agy-fast") pr.agyFastCalls += 1;
        if (info.skill === "context-mode") pr.contextModeCalls += 1;

        dy.savedUsd += savedUsdDirect + savedUsdAvoidCtx;
        if (turn.cmp) turn.cmp.savedUsd += savedUsdDirect + savedUsdAvoidCtx;
      }
    }

    for (const blk of chatBlocks) {
      const remTurns = Math.min(50, Math.max(0, chatActiveTurns - blk.turnIdx - 1));
      const estTok = blk.savedTok * remTurns;
      audit.cmEstAvoidCtxTok += estTok;
      audit.cmEstAvoidCtxUsd += usd(estTok, blk.cachedRate);
    }

    if (chatActiveTurns > 0) {
      audit.bloatedChats.push({
        id: convId.slice(0, 8),
        project,
        turns: chatActiveTurns,
        maxCtx: chatMaxCtx,
        outKB: Math.round(chatOutBytes / 1024),
        fast: chatFast,
        base: chatBase,
        totTok: chatTokTotal,
      });
    }
  }

  let totRounds = 0;
  let totDirectTok = 0;
  let totAvoidCtxTok = 0;
  let totUsdDirect = 0;
  let totUsdAvoidCtx = 0;
  let totUsdAvoidCtxUpper = 0;
  let totSpent = 0;
  for (const m of byModel.values()) totSpent += m.spentUsd;

  const bySkillRows = [...bySkill.entries()]
    .sort((a, b) => (b[1].savedUsdDirect + b[1].savedUsdAvoidCtx) - (a[1].savedUsdDirect + a[1].savedUsdAvoidCtx))
    .map(([skill, s]) => {
      const directTok = s.schemaTok + s.protectTok + s.compressTok;
      totRounds += s.savedRounds;
      totDirectTok += directTok;
      totAvoidCtxTok += s.avoidCtxTok;
      totUsdDirect += s.savedUsdDirect;
      totUsdAvoidCtx += s.savedUsdAvoidCtx;
      totUsdAvoidCtxUpper += s.savedUsdAvoidCtxUpper;
      return {
        skill,
        calls: s.calls,
        ops: s.ops,
        savedRounds: s.savedRounds,
        outputKB: +(s.outputBytes / 1024).toFixed(1),
        directTok,
        compressTok: s.compressTok,
        avoidCtxTok: s.avoidCtxTok,
        savedUsdDirect: s.savedUsdDirect,
        savedUsdAvoidCtx: s.savedUsdAvoidCtx,
        savedUsdAvoidCtxUpper: s.savedUsdAvoidCtxUpper,
      };
    });

  const byModelRows = [...byModel.entries()]
    .sort((a, b) => b[1].spentUsd - a[1].spentUsd)
    .map(([model, m]) => ({
      model,
      turns: m.turns,
      savedRounds: m.savedRounds,
      avoidCtxTok: m.avoidCtxTok,
      spentUsd: m.spentUsd,
      savedUsdDirect: m.savedUsdDirect,
      savedUsdAvoidCtx: m.savedUsdAvoidCtx,
      savedUsdAvoidCtxUpper: m.savedUsdAvoidCtxUpper,
    }));

  const byProjectRows = [...byProject.entries()]
    .filter(([, p]) => p.chats.size > 0)
    .sort((a, b) => b[1].spentUsd - a[1].spentUsd)
    .map(([project, p]) => {
      const savedUsd = p.savedUsdDirect + p.savedUsdAvoidCtx;
      const roiPct = p.spentUsd + savedUsd > 0 ? (savedUsd / (p.spentUsd + savedUsd)) * 100 : 0;
      return {
        project,
        chats: p.chats.size,
        turns: p.turns,
        savedRounds: p.savedRounds,
        outputKB: +(p.outputBytes / 1024).toFixed(1),
        spentUsd: p.spentUsd,
        savedUsdDirect: p.savedUsdDirect,
        savedUsdAvoidCtx: p.savedUsdAvoidCtx,
        savedUsd,
        roiPct,
        baselineCalls: p.baselineCalls,
        agyFastCalls: p.agyFastCalls,
        contextModeCalls: p.contextModeCalls,
      };
    });

  const byDaySorted = Object.fromEntries([...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0])));
  const topNoisyTools = [...byNoisyTool.values()]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5)
    .map((n) => ({
      key: n.key,
      calls: n.calls,
      totalKB: +(n.bytes / 1024).toFixed(1),
      avgKB: +(n.bytes / (n.calls || 1) / 1024).toFixed(1),
    }));

  const totalCtx = audit.inTok + audit.cacheTok + audit.cacheCreateTok;
  return {
    meta: {
      version: VERSION,
      methodology: "conservative-cached-rate",
      brainDirs,
      timezone: tz,
      period: options.periodLabel || "all time",
      filterModel,
      filterProject,
      compareDate: options.compare || null,
    },
    chats: activeChats.size,
    totals: {
      savedRounds: totRounds,
      directTok: totDirectTok,
      avoidCtxTok: totAvoidCtxTok,
      spentUsd: totSpent,
      savedUsdDirect: totUsdDirect,
      savedUsdAvoidCtx: totUsdAvoidCtx,
      savedUsdAvoidCtxUpper: totUsdAvoidCtxUpper,
      savedUsdTotal: totUsdDirect + totUsdAvoidCtx,
      cmEstAvoidCtxTok: audit.cmEstAvoidCtxTok,
      cmEstAvoidCtxUsd: audit.cmEstAvoidCtxUsd,
    },
    audit: {
      ...audit,
      cacheHitPct: totalCtx > 0 ? +((audit.cacheTok / totalCtx) * 100).toFixed(1) : 0,
      avgOutPerTurn: audit.turns > 0 ? Math.round(audit.outTok / audit.turns) : 0,
      byBaselineTool: Object.fromEntries(byBaselineTool),
      topNoisyTools,
      byDay: byDaySorted,
      bloatedChats: audit.bloatedChats.sort((a, b) => b.maxCtx - a.maxCtx).slice(0, 10),
    },
    bySkill: bySkillRows,
    byModel: byModelRows,
    byProject: byProjectRows,
    compare: compareBuckets
      ? {
          splitDate: options.compare,
          before: finalizeCompareBucket(compareBuckets.before),
          after: finalizeCompareBucket(compareBuckets.after),
        }
      : null,
  };
}
