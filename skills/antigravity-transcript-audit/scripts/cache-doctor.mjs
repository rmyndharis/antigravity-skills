import fs from "node:fs";
import {
  VERSION,
  buildPricingMatcher,
  detectProject,
  listTranscripts,
  loadConfig,
  parseLocalDateBound,
  resolveBrainDirs,
  resolveTimeZone,
  unquoteStr,
  usd,
} from "./analyzer.mjs";

const MEDIA_EXT_RE = /\.(png|jpe?g|webp|gif|bmp|heic|heif|pdf|mp4|webm|mov|mp3|wav|m4a|ogg|flac)$/i;
const DEFAULT_TTL_GAP_MS = 5 * 60 * 1000;

function isMediaToolCall(tc) {
  if (!tc || typeof tc !== "object") return false;
  const name = String(tc.name || "");
  const args = tc.args && typeof tc.args === "object" ? tc.args : {};
  if (name === "read_file") {
    if (args.ImageOptions || args.VideoOptions || args.AudioOptions) return true;
    const p = unquoteStr(args.Path || args.path || "");
    if (MEDIA_EXT_RE.test(p)) return true;
  }
  return false;
}

export function analyzeCacheDoctor(options = {}) {
  const cfg = loadConfig(options.configPath || null);
  const getPricing = buildPricingMatcher(cfg.pricing);
  const tz = resolveTimeZone(options.tz);
  const brainDirs = resolveBrainDirs(options.dirs || null);
  const sinceMs = options.sinceMs ?? parseLocalDateBound(options.since, false, tz);
  const untilMs = options.untilMs ?? parseLocalDateBound(options.until, true, tz);
  const filterChat = options.chat || null;
  const filterModel = options.model ? String(options.model).toLowerCase() : null;
  const filterProject = options.project ? String(options.project).toLowerCase() : null;
  const ttlGapMs = Number(options.ttlGapMs) > 0 ? Number(options.ttlGapMs) : DEFAULT_TTL_GAP_MS;

  const gitCache = new Map();
  const projOpts = { projectRoots: cfg.projectRoots, gitCache };

  let totalTurns = 0;
  let coldStarts = 0;
  let missEvents = 0;
  let totalWastedTok = 0;
  let totalWastedUsd = 0;
  let chatsAnalyzed = 0;

  const byCause = new Map();
  const incidents = [];

  const addCause = (cause, tok, wastedUsd) => {
    let c = byCause.get(cause);
    if (!c) {
      c = { cause, count: 0, wastedTok: 0, wastedUsd: 0 };
      byCause.set(cause, c);
    }
    c.count += 1;
    c.wastedTok += tok;
    c.wastedUsd += wastedUsd;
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
    const { project } = detectProject(lines, projOpts);
    if (filterProject && !project.toLowerCase().includes(filterProject)) continue;

    let prev = null;
    let sawMedia = false;
    let sawSystemMsg = false;
    let chatHadActive = false;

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

      if (entry?.type === "SYSTEM_MESSAGE") {
        if (prev) sawSystemMsg = true;
        continue;
      }

      if (entry?.type !== "PLANNER_RESPONSE") continue;

      const ts = entry?.created_at ? Date.parse(entry.created_at) : 0;
      const model = entry.model || "unknown";
      const inTok = Number(entry.input_tokens) || 0;
      const cacheTok = Number(entry.cache_read_tokens) || 0;
      const cacheCreateTok = Number(entry.cache_creation_tokens) || 0;
      const ctxTok = inTok + cacheTok + cacheCreateTok;
      const active = inRange(ts) && (!filterModel || model.toLowerCase().includes(filterModel));

      if (active) {
        chatHadActive = true;
        totalTurns += 1;

        if (!prev) {
          coldStarts += 1;
        } else {
          const hitPct = ctxTok > 0 ? (cacheTok / ctxTok) * 100 : 100;
          const droppedFromPrev = prev.ctxTok > 20_000 && cacheTok < prev.ctxTok * 0.5;
          if (inTok >= 10_000 && (hitPct < 50 || droppedFromPrev)) {
            const p = getPricing(model);
            const wastedUsd = usd(inTok, Math.max(0, p.input - p.cached));
            const gapMs = ts && prev.ts ? Math.max(0, ts - prev.ts) : 0;

            let cause = "unknown-prefix-change";
            let detail = `cache ${Math.round(hitPct)}% (prev ctx ${Math.round(prev.ctxTok / 1000)}k)`;

            if (model !== prev.model) {
              cause = "model-switch";
              detail = `${prev.model} -> ${model}`;
            } else if (sawMedia && prev.ctxTok >= 150_000) {
              cause = "media-after-150k";
              detail = `media read at ${Math.round(prev.ctxTok / 1000)}k ctx`;
            } else if (sawMedia) {
              cause = "media-injected";
              detail = `media read at ${Math.round(prev.ctxTok / 1000)}k ctx`;
            } else if (gapMs >= ttlGapMs) {
              cause = "ttl-idle-gap";
              detail = `idle ${(gapMs / 60_000).toFixed(1)}m`;
            } else if (prev.ctxTok > 40_000 && ctxTok < prev.ctxTok * 0.6) {
              cause = "context-compact-or-reset";
              detail = `ctx ${Math.round(prev.ctxTok / 1000)}k -> ${Math.round(ctxTok / 1000)}k`;
            } else if (sawSystemMsg) {
              cause = "system-or-hook-mutation";
              detail = "SYSTEM_MESSAGE injected between turns";
            }

            missEvents += 1;
            totalWastedTok += inTok;
            totalWastedUsd += wastedUsd;
            addCause(cause, inTok, wastedUsd);
            incidents.push({
              chatId: convId.slice(0, 8),
              project,
              createdAt: entry.created_at || "",
              model,
              cause,
              detail,
              inTok,
              cacheTok,
              prevCtxTok: prev.ctxTok,
              wastedUsd,
            });
          }
        }
      }

      const nextSawMedia = Array.isArray(entry.tool_calls) && entry.tool_calls.some(isMediaToolCall);
      prev = { model, ts, ctxTok };
      sawMedia = nextSawMedia;
      sawSystemMsg = false;
    }

    if (chatHadActive) chatsAnalyzed += 1;
  }

  const causes = [...byCause.values()]
    .sort((a, b) => b.wastedUsd - a.wastedUsd)
    .map((c) => ({
      ...c,
      sharePct: totalWastedUsd > 0 ? +((c.wastedUsd / totalWastedUsd) * 100).toFixed(1) : 0,
    }));

  const topIncidents = incidents
    .sort((a, b) => b.wastedUsd - a.wastedUsd)
    .slice(0, 10);

  return {
    meta: {
      version: VERSION,
      mode: "cache-doctor",
      brainDirs,
      timezone: tz,
      period: options.periodLabel || "all time",
      filterModel,
      filterProject,
      ttlGapMinutes: +(ttlGapMs / 60_000).toFixed(1),
    },
    summary: {
      chats: chatsAnalyzed,
      totalTurns,
      coldStarts,
      missEvents,
      totalWastedTok,
      totalWastedUsd,
    },
    byCause: causes,
    topIncidents,
  };
}
