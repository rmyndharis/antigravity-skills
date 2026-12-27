import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { VERSION, buildPricingMatcher, loadConfig, usd } from "./analyzer.mjs";

const CHARS_PER_TOKEN = 4;

function estTok(bytes) {
  return Math.ceil(Math.max(0, bytes) / CHARS_PER_TOKEN);
}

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
    // ignore malformed config.json
  }
  return disabled;
}

function parseFrontmatterMeta(content) {
  const m = content.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { frontmatter: "", fields: {} };
  const fm = m[1];
  const fields = {};
  const lines = fm.split(/\r?\n/);
  let curKey = null;
  for (const line of lines) {
    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (kv) {
      curKey = kv[1].toLowerCase();
      const val = kv[2].trim();
      fields[curKey] = val === ">" || val === "|" || val === ">-" || val === "|-" ? "" : val.replace(/^["']|["']$/g, "");
    } else if (curKey && /^\s+/.test(line)) {
      fields[curKey] = (fields[curKey] ? fields[curKey] + " " : "") + line.trim();
    }
  }
  return { frontmatter: fm, fields };
}

function walkFiles(dir, predicate, out = [], depth = 0) {
  if (depth > 5 || !fs.existsSync(dir)) return out;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const ent of entries) {
    if (ent.name.startsWith(".") || ent.name === "node_modules") continue;
    const full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkFiles(full, predicate, out, depth + 1);
    } else if (ent.isFile() && predicate(ent.name, full)) {
      out.push(full);
    }
  }
  return out;
}

function scanRules(configDir, disabledPlugins) {
  const items = [];
  const addRuleFile = (filePath, owner, enabled) => {
    try {
      const content = fs.readFileSync(filePath, "utf8");
      const bytes = Buffer.byteLength(content, "utf8");
      const { fields } = parseFrontmatterMeta(content);
      const trigger = (fields.trigger || "").toLowerCase();
      const conditional = Boolean(
        (trigger && trigger !== "always_on" && trigger !== "always") ||
        (!trigger && fields.description && !fields.always_on)
      );
      const metaBytes = conditional
        ? Buffer.byteLength(`- ${filePath}: ${fields.description || path.basename(filePath)}\n`, "utf8")
        : bytes;
      items.push({
        owner,
        file: path.basename(filePath),
        enabled,
        conditional,
        fullBytes: bytes,
        promptBytes: enabled ? metaBytes : 0,
        promptTok: enabled ? estTok(metaBytes) : 0,
      });
    } catch {
      // skip unreadable rule
    }
  };

  for (const f of walkFiles(path.join(configDir, "rules"), (n) => n.endsWith(".md"))) {
    addRuleFile(f, "(user)", true);
  }

  const pluginsDir = path.join(configDir, "plugins");
  if (fs.existsSync(pluginsDir)) {
    for (const ent of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const enabled = !disabledPlugins.has(ent.name);
      const rulesDir = path.join(pluginsDir, ent.name, "rules");
      for (const f of walkFiles(rulesDir, (n) => n.endsWith(".md"))) {
        addRuleFile(f, ent.name, enabled);
      }
    }
  }
  return items.sort((a, b) => b.promptTok - a.promptTok);
}

function scanSkills(configDir, disabledPlugins) {
  const items = [];
  const addSkill = (filePath, owner, enabled) => {
    try {
      const content = fs.readFileSync(filePath, "utf8");
      const fullBytes = Buffer.byteLength(content, "utf8");
      const { fields } = parseFrontmatterMeta(content);
      const name = fields.name || path.basename(path.dirname(filePath));
      const desc = fields.description || "";
      // System prompt index entry: "- <name> (<path>): <description>\n"
      const indexBytes = Buffer.byteLength(`- ${name} (${filePath}): ${desc}\n`, "utf8");
      items.push({
        owner,
        name,
        enabled,
        indexBytes: enabled ? indexBytes : 0,
        indexTok: enabled ? estTok(indexBytes) : 0,
        fullTok: estTok(fullBytes),
      });
    } catch {
      // skip unreadable skill
    }
  };

  for (const f of walkFiles(path.join(configDir, "skills"), (n) => n === "SKILL.md")) {
    addSkill(f, "(user)", true);
  }

  const pluginsDir = path.join(configDir, "plugins");
  if (fs.existsSync(pluginsDir)) {
    for (const ent of fs.readdirSync(pluginsDir, { withFileTypes: true })) {
      if (!ent.isDirectory()) continue;
      const enabled = !disabledPlugins.has(ent.name);
      const skillsDir = path.join(pluginsDir, ent.name, "skills");
      for (const f of walkFiles(skillsDir, (n) => n === "SKILL.md")) {
        addSkill(f, ent.name, enabled);
      }
    }
  }
  return items.sort((a, b) => b.indexTok - a.indexTok);
}

function scanMcp(mcpDir) {
  const servers = [];
  const toolOwners = new Map();
  if (!mcpDir || !fs.existsSync(mcpDir)) return { servers, duplicateTools: [] };

  let entries;
  try {
    entries = fs.readdirSync(mcpDir, { withFileTypes: true });
  } catch {
    return { servers, duplicateTools: [] };
  }

  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const srvDir = path.join(mcpDir, ent.name);
    let files;
    try {
      files = fs.readdirSync(srvDir, { withFileTypes: true });
    } catch {
      continue;
    }
    let tools = 0;
    let schemaBytes = 0;
    let instructionsBytes = 0;
    for (const f of files) {
      if (!f.isFile()) continue;
      const fp = path.join(srvDir, f.name);
      let size = 0;
      try {
        size = fs.statSync(fp).size;
      } catch {
        continue;
      }
      if (f.name.endsWith(".json")) {
        tools += 1;
        schemaBytes += size;
        const toolName = f.name.slice(0, -5);
        const owners = toolOwners.get(toolName) || [];
        owners.push(ent.name);
        toolOwners.set(toolName, owners);
      } else if (f.name.toLowerCase() === "instructions.md") {
        instructionsBytes += size;
      }
    }
    const totalBytes = schemaBytes + instructionsBytes;
    const schemaTok = estTok(totalBytes);
    const lazyIndexTok = estTok(tools * 28 + ent.name.length + 16);
    servers.push({
      server: ent.name,
      tools,
      schemaBytes,
      instructionsBytes,
      schemaTok,
      lazyIndexTok,
      heavy: schemaTok >= 3000 || tools >= 15,
    });
  }

  servers.sort((a, b) => b.schemaTok - a.schemaTok);
  const duplicateTools = [...toolOwners.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([tool, owners]) => ({ tool, servers: owners.sort() }))
    .sort((a, b) => b.servers.length - a.servers.length || a.tool.localeCompare(b.tool));

  return { servers, duplicateTools };
}

export function analyzeBudget(options = {}) {
  const cfg = loadConfig(options.configPath || null);
  const getPricing = buildPricingMatcher(cfg.pricing);
  const pricing = getPricing(options.model || "default");

  const home = os.homedir();
  const configDir = options.configDir
    ? path.resolve(options.configDir)
    : path.join(home, ".gemini", "config");
  const mcpDir = options.mcpDir
    ? path.resolve(options.mcpDir)
    : path.join(home, ".gemini", "antigravity", "mcp");

  const disabledPlugins = readDisabledPlugins(configDir);
  const rules = scanRules(configDir, disabledPlugins);
  const skills = scanSkills(configDir, disabledPlugins);
  const { servers: mcpServers, duplicateTools } = scanMcp(mcpDir);

  const activeRules = rules.filter((r) => r.enabled);
  const rulesTok = activeRules.reduce((sum, r) => sum + r.promptTok, 0);
  const activeSkills = skills.filter((s) => s.enabled);
  const skillsIndexTok = activeSkills.reduce((sum, s) => sum + s.indexTok, 0);
  const mcpFullSchemaTok = mcpServers.reduce((sum, s) => sum + s.schemaTok, 0);
  const mcpLazyIndexTok = mcpServers.reduce((sum, s) => sum + s.lazyIndexTok, 0);

  // Per-turn baseline tax: rules + skill index + MCP lazy names (full schema if eager)
  const baselineMinTok = rulesTok + skillsIndexTok + mcpLazyIndexTok;
  const baselineMaxTok = rulesTok + skillsIndexTok + mcpFullSchemaTok;

  const recommendations = [];
  for (const r of activeRules.filter((x) => !x.conditional && x.promptTok >= 1500).slice(0, 3)) {
    recommendations.push(`Rule "${r.owner}/${r.file}" costs ~${r.promptTok} tok every turn; trim or make conditional.`);
  }
  for (const s of mcpServers.filter((x) => x.heavy).slice(0, 3)) {
    recommendations.push(`MCP "${s.server}" has ${s.tools} tools (~${s.schemaTok} tok full schema); keep lazy-loaded or disable if unused.`);
  }
  if (activeSkills.length > 40) {
    recommendations.push(`${activeSkills.length} enabled skills add ~${skillsIndexTok} tok/turn to the system index; uninstall unused skills.`);
  }
  if (duplicateTools.length > 0) {
    recommendations.push(`${duplicateTools.length} duplicate MCP tool name(s) found across servers (${duplicateTools.slice(0, 3).map((d) => d.tool).join(", ")}).`);
  }

  return {
    meta: {
      version: VERSION,
      mode: "budget",
      configDir,
      mcpDir,
      pricingTier: pricing.tier,
    },
    summary: {
      enabledRules: activeRules.length,
      alwaysOnRules: activeRules.filter((r) => !r.conditional).length,
      conditionalRules: activeRules.filter((r) => r.conditional).length,
      rulesTok,
      enabledSkills: activeSkills.length,
      skillsIndexTok,
      mcpServers: mcpServers.length,
      mcpTools: mcpServers.reduce((sum, s) => sum + s.tools, 0),
      mcpLazyIndexTok,
      mcpFullSchemaTok,
      disabledPlugins: disabledPlugins.size,
      baselineMinTok,
      baselineMaxTok,
      costPer100TurnsCachedMin: usd(baselineMinTok * 100, pricing.cached),
      costPer100TurnsCachedMax: usd(baselineMaxTok * 100, pricing.cached),
      costPer100TurnsUncachedMin: usd(baselineMinTok * 100, pricing.input),
      costPer100TurnsUncachedMax: usd(baselineMaxTok * 100, pricing.input),
    },
    rules,
    topSkills: activeSkills.slice(0, 15),
    mcpServers,
    duplicateTools,
    recommendations,
  };
}
