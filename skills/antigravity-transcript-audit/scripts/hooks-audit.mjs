import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { VERSION } from "./analyzer.mjs";

const HOT_EVENTS = new Set(["PreToolUse", "PostToolUse", "PreInvocation"]);
const HOOK_EVENTS = new Set([
  "PreToolUse", "PostToolUse", "PreInvocation", "PostInvocation",
  "SessionStart", "SessionEnd", "Stop", "SubagentStop", "Notification", "UserPromptSubmit",
]);

function readDisabledPlugins(configDir) {
  const disabled = new Set();
  const cfgFile = path.join(configDir, "config.json");
  if (!fs.existsSync(cfgFile)) return disabled;
  try {
    const parsed = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
    if (parsed?.plugins && typeof parsed.plugins === "object") {
      for (const [name, meta] of Object.entries(parsed.plugins)) {
        if (meta && meta.enabled === false) disabled.add(name);
      }
    }
    if (Array.isArray(parsed?.disabledPlugins)) {
      for (const name of parsed.disabledPlugins) disabled.add(String(name));
    }
  } catch {
    // ignore
  }
  return disabled;
}

function extractEntries(parsed, pluginName, baseDir, enabled) {
  const out = [];
  if (!parsed || typeof parsed !== "object") return out;

  const pushEventList = (groupName, eventName, list) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || typeof item !== "object") continue;
      if (Array.isArray(item.hooks)) {
        const matcher = item.matcher !== undefined ? String(item.matcher) : "*";
        for (const h of item.hooks) {
          if (!h || typeof h !== "object") continue;
          out.push({
            plugin: pluginName,
            group: groupName,
            event: eventName,
            matcher,
            type: h.type || "command",
            command: String(h.command || ""),
            timeout: Number(h.timeout) || 0,
            baseDir,
            enabled,
          });
        }
      } else if (item.command || item.type) {
        out.push({
          plugin: pluginName,
          group: groupName,
          event: eventName,
          matcher: item.matcher !== undefined ? String(item.matcher) : "*",
          type: item.type || "command",
          command: String(item.command || ""),
          timeout: Number(item.timeout) || 0,
          baseDir,
          enabled,
        });
      }
    }
  };

  for (const [topKey, topVal] of Object.entries(parsed)) {
    if (HOOK_EVENTS.has(topKey) && Array.isArray(topVal)) {
      pushEventList(pluginName, topKey, topVal);
    } else if (topVal && typeof topVal === "object" && !Array.isArray(topVal)) {
      for (const [evKey, evVal] of Object.entries(topVal)) {
        pushEventList(topKey, evKey, evVal);
      }
    }
  }
  return out;
}

function findReferencedScript(command, baseDir) {
  const m = command.match(/(?:^|\s)(?:node|python3?|bash|sh|deno|bun)\s+(?!-[a-zA-Z])(?:"([^"]+)"|'([^']+)'|(\S+))/);
  if (!m) return null;
  const raw = m[1] || m[2] || m[3] || "";
  if (!raw || raw.startsWith("-")) return null;
  const resolved = path.isAbsolute(raw) ? raw : path.resolve(baseDir, raw);
  return { raw, resolved, exists: fs.existsSync(resolved) };
}

export function analyzeHooks(options = {}) {
  const home = os.homedir();
  const configDir = options.configDir
    ? path.resolve(options.configDir)
    : path.join(home, ".gemini", "config");
  const disabledPlugins = readDisabledPlugins(configDir);

  const hooks = [];
  const findings = [];
  const pluginsWithHooks = new Set();

  const inspectFile = (filePath, pluginName, baseDir, enabled) => {
    if (!fs.existsSync(filePath)) return;
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    } catch (err) {
      findings.push({
        severity: "error",
        code: "invalid-json",
        plugin: pluginName,
        event: "*",
        message: `Malformed hooks.json: ${err.message}`,
      });
      return;
    }
    const entries = extractEntries(parsed, pluginName, baseDir, enabled);
    if (entries.length > 0) pluginsWithHooks.add(pluginName);
    hooks.push(...entries);
  };

  inspectFile(path.join(configDir, "hooks.json"), "(user)", configDir, true);

  const pluginsDir = path.join(configDir, "plugins");
  if (fs.existsSync(pluginsDir)) {
    for (const ent of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const pDir = path.join(pluginsDir, ent.name);
      const enabled = !disabledPlugins.has(ent.name);
      inspectFile(path.join(pDir, "hooks.json"), ent.name, pDir, enabled);
    }
  }

  const eventMatcherMap = new Map();

  for (const h of hooks) {
    const scriptRef = findReferencedScript(h.command, h.baseDir);
    h.scriptPath = scriptRef ? scriptRef.raw : null;
    h.scriptExists = scriptRef ? scriptRef.exists : null;

    if (scriptRef && !scriptRef.exists) {
      findings.push({
        severity: "error",
        code: "missing-script",
        plugin: h.plugin,
        event: h.event,
        message: `Script not found: ${scriptRef.raw}`,
      });
    }

    if (h.enabled && HOT_EVENTS.has(h.event) && (!h.matcher || h.matcher === "*")) {
      findings.push({
        severity: "warn",
        code: "wildcard-hot-event",
        plugin: h.plugin,
        event: h.event,
        message: `Wildcard matcher "*" on hot event ${h.event} fires on every call/turn.`,
      });
    }

    if (h.enabled && h.timeout > 10) {
      findings.push({
        severity: "warn",
        code: "high-timeout",
        plugin: h.plugin,
        event: h.event,
        message: `Synchronous hook timeout ${h.timeout}s (>10s) can stall turns.`,
      });
    }

    if (h.enabled && (/\b(curl|wget)\b/.test(h.command) || /(?:^|\s)(?:node\s+-e|bash\s+-c|sh\s+-c)\b/.test(h.command))) {
      findings.push({
        severity: "info",
        code: "inline-or-network-cmd",
        plugin: h.plugin,
        event: h.event,
        message: `Inline eval or network command in ${h.event} hook (review manually).`,
      });
    }

    if (h.enabled) {
      const key = `${h.event}::${h.matcher}`;
      const list = eventMatcherMap.get(key) || [];
      list.push(h.plugin);
      eventMatcherMap.set(key, list);
    }
  }

  for (const [key, plugins] of eventMatcherMap.entries()) {
    if (plugins.length > 1) {
      const [event, matcher] = key.split("::");
      findings.push({
        severity: "warn",
        code: "duplicate-event-hook",
        plugin: plugins.join(", "),
        event,
        message: `${plugins.length} active hooks compete on ${event} (matcher: "${matcher}").`,
      });
    }
  }

  const order = { error: 0, warn: 1, info: 2 };
  findings.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9));

  return {
    meta: {
      version: VERSION,
      mode: "hooks",
      configDir,
    },
    summary: {
      pluginsWithHooks: pluginsWithHooks.size,
      totalHooks: hooks.length,
      activeHooks: hooks.filter((h) => h.enabled).length,
      errors: findings.filter((f) => f.severity === "error").length,
      warnings: findings.filter((f) => f.severity === "warn").length,
      infos: findings.filter((f) => f.severity === "info").length,
    },
    hooks: hooks.map(({ baseDir, ...rest }) => rest),
    findings,
  };
}
