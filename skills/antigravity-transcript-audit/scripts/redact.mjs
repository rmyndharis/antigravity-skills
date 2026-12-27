import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { VERSION, listTranscripts, resolveBrainDirs } from "./analyzer.mjs";

const SECRET_RULES = [
  { re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, rep: "[REDACTED_GH_TOKEN]" },
  { re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, rep: "[REDACTED_GH_TOKEN]" },
  { re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/g, rep: "[REDACTED_API_KEY]" },
  { re: /\bsk-[A-Za-z0-9_-]{20,}\b/g, rep: "[REDACTED_API_KEY]" },
  { re: /\bAIza[0-9A-Za-z_-]{35}\b/g, rep: "[REDACTED_GOOGLE_KEY]" },
  { re: /\bAKIA[0-9A-Z]{16}\b/g, rep: "[REDACTED_AWS_KEY]" },
  { re: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g, rep: "[REDACTED_SLACK_TOKEN]" },
  { re: /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, rep: "Bearer [REDACTED_TOKEN]" },
  { re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, rep: "[REDACTED_JWT]" },
  { re: /\b(api[_-]?key|access[_-]?token|auth[_-]?token|secret[_-]?key|password|passwd)\s*([=:])\s*(["']?)[^\s"',;}{]{10,}\3/gi, rep: "$1$2$3[REDACTED_SECRET]$3" },
];

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\b/g;
const UNIX_HOME_RE = /(\/(?:home|Users)\/)([^/\s"'`\\]+)/g;
const WIN_HOME_RE = /([A-Za-z]:[\\/]+Users[\\/]+)([^/\\\s"'`]+)/gi;

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function redactString(input, counts, currentHomeRe) {
  if (typeof input !== "string" || !input) return input;
  let s = input;

  for (const { re, rep } of SECRET_RULES) {
    s = s.replace(re, (...args) => {
      counts.secrets += 1;
      return typeof rep === "string" && rep.includes("$1")
        ? args[0].replace(re, rep)
        : rep;
    });
  }

  s = s.replace(EMAIL_RE, () => {
    counts.emails += 1;
    return "[REDACTED_EMAIL]";
  });

  s = s.replace(IPV4_RE, (ip) => {
    if (ip === "127.0.0.1" || ip === "0.0.0.0") return ip;
    counts.ips += 1;
    return "[REDACTED_IP]";
  });

  if (currentHomeRe) {
    s = s.replace(currentHomeRe, () => {
      counts.homePaths += 1;
      return "/home/[USER]";
    });
  }

  s = s.replace(UNIX_HOME_RE, (m, prefix, user) => {
    if (user === "[USER]") return m;
    counts.homePaths += 1;
    return `${prefix}[USER]`;
  });

  s = s.replace(WIN_HOME_RE, (m, prefix, user) => {
    if (user === "[USER]") return m;
    counts.homePaths += 1;
    return `${prefix}[USER]`;
  });

  return s;
}

function redactValue(val, counts, currentHomeRe) {
  if (typeof val === "string") return redactString(val, counts, currentHomeRe);
  if (Array.isArray(val)) return val.map((v) => redactValue(v, counts, currentHomeRe));
  if (val && typeof val === "object") {
    const out = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = redactValue(v, counts, currentHomeRe);
    }
    return out;
  }
  return val;
}

export function resolveRedactSource(target, dirsOption = null) {
  if (!target) throw new Error("Missing target for --redact (<chatId|filePath>).");
  const candidate = target.startsWith("~/") ? path.join(os.homedir(), target.slice(2)) : target;
  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return { sourcePath: path.resolve(candidate), chatId: null };
  }

  const brainDirs = resolveBrainDirs(dirsOption);
  const transcripts = listTranscripts(brainDirs, null);
  const exact = transcripts.find((t) => t.convId === target);
  if (exact) return { sourcePath: exact.txPath, chatId: exact.convId };

  const prefixMatches = transcripts.filter((t) => t.convId.startsWith(target));
  if (prefixMatches.length === 1) {
    return { sourcePath: prefixMatches[0].txPath, chatId: prefixMatches[0].convId };
  }
  if (prefixMatches.length > 1) {
    throw new Error(`Ambiguous chat prefix "${target}" matched ${prefixMatches.length} chats.`);
  }
  throw new Error(`Transcript or file not found: ${target}`);
}

export function redactTranscript(target, options = {}) {
  const { sourcePath, chatId } = resolveRedactSource(target, options.dirs || null);
  const raw = fs.readFileSync(sourcePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const counts = { secrets: 0, emails: 0, ips: 0, homePaths: 0 };

  const homedir = options.homedir !== undefined ? options.homedir : os.homedir();
  const currentHomeRe = homedir && homedir.length > 3
    ? new RegExp(escapeRegex(homedir.replace(/\\/g, "/")), "g")
    : null;

  const redactedLines = [];
  let nonEmptyLines = 0;

  for (const line of lines) {
    if (!line.trim()) continue;
    nonEmptyLines += 1;
    try {
      const parsed = JSON.parse(line);
      redactedLines.push(JSON.stringify(redactValue(parsed, counts, currentHomeRe)));
    } catch {
      redactedLines.push(redactString(line, counts, currentHomeRe));
    }
  }

  const content = redactedLines.join("\n") + (redactedLines.length ? "\n" : "");
  const totalRedactions = counts.secrets + counts.emails + counts.ips + counts.homePaths;

  return {
    meta: {
      version: VERSION,
      mode: "redact",
      chatId,
      lines: nonEmptyLines,
    },
    redactions: { ...counts, total: totalRedactions },
    content,
  };
}
