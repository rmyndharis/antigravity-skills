export function fmtUsd(v) {
  if (v >= 1) return "$" + v.toFixed(2);
  if (v >= 0.01) return "$" + v.toFixed(3);
  return "$" + v.toFixed(4);
}

export function fmtNum(n) {
  return Math.round(n).toLocaleString("en-US").replace(/,/g, " ");
}

function fmtDelta(before, after, unit = "", lowerIsBetter = false) {
  if (!Number.isFinite(before) || !Number.isFinite(after)) return "n/a";
  const diff = after - before;
  const sign = diff > 0 ? "+" : "";
  const formatted = unit === "$"
    ? `${diff < 0 ? "-" : sign}${fmtUsd(Math.abs(diff))}`
    : unit === "%"
      ? `${sign}${diff.toFixed(1)}pp`
      : `${sign}${fmtNum(diff)}${unit}`;
  const arrow = diff === 0 ? "" : (lowerIsBetter ? (diff < 0 ? " (better)" : " (worse)") : (diff > 0 ? " (better)" : " (worse)"));
  return `${formatted}${arrow}`;
}

export function formatText(res, options = {}) {
  const topN = options.topN || 15;
  const showAudit = Boolean(options.showAudit);
  const { meta, totals, audit, bySkill, byModel, byProject, compare } = res;
  const out = [];

  const filters = [];
  if (meta.filterModel) filters.push(`model~"${meta.filterModel}"`);
  if (meta.filterProject) filters.push(`project~"${meta.filterProject}"`);
  const extra = filters.length ? `, ${filters.join(", ")}` : "";

  out.push(`Skill Savings & Transcript Audit v${meta.version} (chats: ${res.chats}, ${meta.period}, tz: ${meta.timezone}${extra})`);
  out.push("=".repeat(102));
  out.push(
    "Skill".padEnd(16) +
    "Calls".padStart(7) +
    "Ops".padStart(7) +
    "SavedRnds".padStart(11) +
    "OutKB".padStart(9) +
    "DirectTok".padStart(12) +
    "AvoidCtxTok".padStart(14) +
    "Direct$".padStart(10) +
    "AvoidCtx$".padStart(12)
  );
  out.push("-".repeat(102));

  for (const s of bySkill) {
    out.push(
      s.skill.padEnd(16) +
      String(s.calls).padStart(7) +
      String(s.ops).padStart(7) +
      String(s.savedRounds).padStart(11) +
      s.outputKB.toFixed(1).padStart(9) +
      fmtNum(s.directTok).padStart(12) +
      fmtNum(s.avoidCtxTok).padStart(14) +
      fmtUsd(s.savedUsdDirect).padStart(10) +
      fmtUsd(s.savedUsdAvoidCtx).padStart(12)
    );
  }
  out.push("=".repeat(102));
  out.push(
    `TOTAL: saved rounds ${fmtNum(totals.savedRounds)} | direct ~${fmtNum(totals.directTok)} tok (${fmtUsd(totals.savedUsdDirect)}) | avoided ctx ~${fmtNum(totals.avoidCtxTok)} tok (${fmtUsd(totals.savedUsdAvoidCtx)} @ cached rate)`
  );

  out.push(`\nBy Project (top ${Math.min(topN, byProject.length)} of ${byProject.length}, sorted by Spent$):`);
  out.push("-".repeat(108));
  out.push(
    "Project".padEnd(32) +
    "Chats".padStart(6) +
    "Turns".padStart(7) +
    "Rnds".padStart(6) +
    "Spent$".padStart(10) +
    "Saved$".padStart(10) +
    "Save%".padStart(7) +
    "Base".padStart(7) +
    "Fast".padStart(6) +
    "Ctx".padStart(5)
  );
  out.push("-".repeat(108));
  for (const p of byProject.slice(0, topN)) {
    const label = p.project.length > 31 ? p.project.slice(0, 28) + "..." : p.project;
    out.push(
      label.padEnd(32) +
      String(p.chats).padStart(6) +
      String(p.turns).padStart(7) +
      String(p.savedRounds).padStart(6) +
      fmtUsd(p.spentUsd).padStart(10) +
      fmtUsd(p.savedUsd).padStart(10) +
      (p.roiPct.toFixed(1) + "%").padStart(7) +
      String(p.baselineCalls).padStart(7) +
      String(p.agyFastCalls).padStart(6) +
      String(p.contextModeCalls).padStart(5)
    );
  }

  out.push("\nBy Model (API equiv USD, reference pricing):");
  out.push("-".repeat(102));
  out.push(
    "Model".padEnd(32) +
    "Turns".padStart(7) +
    "SavedRnds".padStart(11) +
    "AvoidCtxTok".padStart(14) +
    "Spent$".padStart(11) +
    "Direct$".padStart(10) +
    "AvoidCtx$".padStart(12)
  );
  out.push("-".repeat(102));
  for (const m of byModel) {
    out.push(
      m.model.padEnd(32) +
      String(m.turns).padStart(7) +
      String(m.savedRounds).padStart(11) +
      fmtNum(m.avoidCtxTok).padStart(14) +
      fmtUsd(m.spentUsd).padStart(11) +
      fmtUsd(m.savedUsdDirect).padStart(10) +
      fmtUsd(m.savedUsdAvoidCtx).padStart(12)
    );
  }
  out.push("-".repeat(102));

  const overallPct = totals.spentUsd + totals.savedUsdTotal > 0
    ? ((totals.savedUsdTotal / (totals.spentUsd + totals.savedUsdTotal)) * 100).toFixed(1)
    : "0.0";
  out.push(
    `API equiv spent: ${fmtUsd(totals.spentUsd)} | Saved: ${fmtUsd(totals.savedUsdTotal)} (${overallPct}% of est. baseline) — direct ${fmtUsd(totals.savedUsdDirect)}, avoided ctx ${fmtUsd(totals.savedUsdAvoidCtx)}`
  );
  if (audit.cmEstAvoidCtxUsd > 0) {
    out.push(
      `Context-mode est. avoided ctx re-sends (<=50 rem. turns @ cached rate): ~${fmtNum(audit.cmEstAvoidCtxTok)} tok (${fmtUsd(audit.cmEstAvoidCtxUsd)})`
    );
  }
  const pct = (n) => (audit.turns > 0 ? ((n / audit.turns) * 100).toFixed(1) + "%" : "0.0%");
  out.push(
    `Efficiency: cache hit ${audit.cacheHitPct}% | avg out ${audit.avgOutPerTurn} tok/turn | >150k ctx: ${audit.over150k} (${pct(audit.over150k)}) | >200k: ${audit.over200k} (${pct(audit.over200k)}) | >300k: ${audit.over300k} (${pct(audit.over300k)})`
  );

  if (compare) {
    const b = compare.before;
    const a = compare.after;
    out.push(`\nA/B Comparison (split: ${compare.splitDate}, before vs after):`);
    out.push("-".repeat(86));
    out.push("Metric".padEnd(22) + "Before".padStart(14) + "After".padStart(14) + "Delta".padStart(26));
    out.push("-".repeat(86));
    const rows = [
      ["Chats / Turns", `${b.chats} / ${b.turns}`, `${a.chats} / ${a.turns}`, ""],
      ["Avg Ctx (tok)", fmtNum(b.avgCtxTok), fmtNum(a.avgCtxTok), fmtDelta(b.avgCtxTok, a.avgCtxTok, "", true)],
      ["Avg Out (tok)", fmtNum(b.avgOutTok), fmtNum(a.avgOutTok), fmtDelta(b.avgOutTok, a.avgOutTok, "", true)],
      ["Cache Hit", `${b.cacheHitPct}%`, `${a.cacheHitPct}%`, fmtDelta(b.cacheHitPct, a.cacheHitPct, "%", false)],
      ["Spent / Turn", fmtUsd(b.spentPerTurn), fmtUsd(a.spentPerTurn), fmtDelta(b.spentPerTurn, a.spentPerTurn, "$", true)],
      ["Save %", `${b.savePct}%`, `${a.savePct}%`, fmtDelta(b.savePct, a.savePct, "%", false)],
      ["Fast Share", `${b.fastSharePct}%`, `${a.fastSharePct}%`, fmtDelta(b.fastSharePct, a.fastSharePct, "%", false)],
      [">150k Ctx Turns", `${b.over150kPct}%`, `${a.over150kPct}%`, fmtDelta(b.over150kPct, a.over150kPct, "%", true)],
    ];
    for (const [k, bv, av, dv] of rows) {
      out.push(k.padEnd(22) + String(bv).padStart(14) + String(av).padStart(14) + String(dv).padStart(26));
    }
  }

  if (showAudit) {
    out.push("\nAudit Diagnostics:");
    out.push("-".repeat(86));
    out.push(
      `Blocked baseline reads (context-mode): ${audit.blockedBaselineCalls} | [lean-ctx] nudges: ${audit.leanCtxNudges}`
    );
    out.push(
      `Cache-miss spikes (>30k inTok, cache<inTok): ${audit.cacheMissSpikes.count} (est. extra ${fmtUsd(audit.cacheMissSpikes.extraUsd)})`
    );
    out.push(
      `/compact opportunity (>200k ctx -> 60k): ${audit.compactOpportunity.turns} turns, ~${fmtNum(audit.compactOpportunity.excessTok)} excess tok (est. ${fmtUsd(audit.compactOpportunity.estSavedUsd)} @ cached rate)`
    );
    out.push(
      `Duplicate exact read_file: ${audit.dupReads} (${Math.round(audit.dupReadBytes / 1024)} KB) | Sequential same-file read_file: ${audit.seqSameFileReads}`
    );

    out.push("\nBaseline Tool Breakdown:");
    out.push("-".repeat(70));
    for (const [tool, b] of Object.entries(audit.byBaselineTool).sort((a, b) => b[1].bytes - a[1].bytes)) {
      out.push(
        tool.padEnd(18) +
        String(b.calls).padStart(8) +
        ((b.bytes / 1024 / 1024).toFixed(2) + " MB").padStart(12) +
        (`avg ${Math.round(b.bytes / (b.calls || 1))}B`).padStart(14) +
        (`err ${b.errs}`).padStart(10)
      );
    }

    if (audit.topNoisyTools.length) {
      out.push("\nTop 5 Noisy Tool Outputs:");
      out.push("-".repeat(86));
      for (const n of audit.topNoisyTools) {
        const lbl = n.key.length > 52 ? n.key.slice(0, 49) + "..." : n.key;
        out.push(
          lbl.padEnd(54) +
          `x${n.calls}`.padStart(6) +
          `${n.totalKB.toFixed(1)} KB`.padStart(13) +
          `avg ${n.avgKB.toFixed(1)} KB`.padStart(13)
        );
      }
    }

    out.push("\nTop 8 Bloated Chats (by maxCtx):");
    out.push("-".repeat(102));
    for (const c of audit.bloatedChats.slice(0, 8)) {
      const pLabel = c.project.length > 26 ? c.project.slice(0, 23) + "..." : c.project;
      out.push(
        `${c.id}  ${pLabel.padEnd(28)} turns=${String(c.turns).padStart(3)}  maxCtx=${fmtNum(c.maxCtx).padStart(7)}  base=${String(c.base).padStart(3)}  fast=${String(c.fast).padStart(2)}`
      );
    }

    out.push("\nBy Day (recent 10):");
    out.push("-".repeat(102));
    for (const [day, d] of Object.entries(audit.byDay).slice(-10)) {
      const cPct = d.inTok + d.cacheTok > 0 ? ((d.cacheTok / (d.inTok + d.cacheTok)) * 100).toFixed(1) : "0.0";
      out.push(
        `${day}  turns=${String(d.turns).padStart(4)}  avgOut=${String(Math.round(d.outTok / (d.turns || 1))).padStart(4)}  cache=${cPct.padStart(5)}%  spent=${fmtUsd(d.spentUsd).padStart(8)}  saved=${fmtUsd(d.savedUsd).padStart(8)}  base=${String(d.base).padStart(4)}  fast=${String(d.fast).padStart(3)}`
      );
    }
  }

  out.push("Methodology: conservative cached-rate model for avoided ctx rounds; USD uses estimated reference tier pricing (100% local, read-only).");
  return out.join("\n");
}

export function formatMarkdown(res, options = {}) {
  const topN = options.topN || 15;
  const { meta, totals, audit, bySkill, byModel, byProject, compare } = res;
  const overallPct = totals.spentUsd + totals.savedUsdTotal > 0
    ? ((totals.savedUsdTotal / (totals.spentUsd + totals.savedUsdTotal)) * 100).toFixed(1)
    : "0.0";
  const lines = [
    `# Skill Savings & Transcript Audit (v${meta.version})`,
    "",
    `- **Period:** ${meta.period} (tz: \`${meta.timezone}\`, chats: ${res.chats})`,
    `- **API equiv spent:** ${fmtUsd(totals.spentUsd)} | **Saved:** ${fmtUsd(totals.savedUsdTotal)} (${overallPct}%)`,
    `- **Saved rounds:** ${fmtNum(totals.savedRounds)} | **Direct:** ~${fmtNum(totals.directTok)} tok (${fmtUsd(totals.savedUsdDirect)}) | **Avoided ctx:** ~${fmtNum(totals.avoidCtxTok)} tok (${fmtUsd(totals.savedUsdAvoidCtx)})`,
    `- **Efficiency:** cache hit ${audit.cacheHitPct}%, avg out ${audit.avgOutPerTurn} tok/turn, >150k ctx: ${audit.over150k}, >200k: ${audit.over200k}`,
    "",
    "## By Skill",
    "",
    "| Skill | Calls | Ops | SavedRnds | OutKB | DirectTok | AvoidCtxTok | Direct$ | AvoidCtx$ |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...bySkill.map((s) =>
      `| ${s.skill} | ${s.calls} | ${s.ops} | ${s.savedRounds} | ${s.outputKB.toFixed(1)} | ${fmtNum(s.directTok)} | ${fmtNum(s.avoidCtxTok)} | ${fmtUsd(s.savedUsdDirect)} | ${fmtUsd(s.savedUsdAvoidCtx)} |`
    ),
    "",
    `## By Project (top ${Math.min(topN, byProject.length)})`,
    "",
    "| Project | Chats | Turns | Rnds | Spent$ | Saved$ | Save% | Base | Fast | Ctx |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...byProject.slice(0, topN).map((p) =>
      `| ${p.project} | ${p.chats} | ${p.turns} | ${p.savedRounds} | ${fmtUsd(p.spentUsd)} | ${fmtUsd(p.savedUsd)} | ${p.roiPct.toFixed(1)}% | ${p.baselineCalls} | ${p.agyFastCalls} | ${p.contextModeCalls} |`
    ),
    "",
    "## By Model",
    "",
    "| Model | Turns | SavedRnds | AvoidCtxTok | Spent$ | Direct$ | AvoidCtx$ |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...byModel.map((m) =>
      `| ${m.model} | ${m.turns} | ${m.savedRounds} | ${fmtNum(m.avoidCtxTok)} | ${fmtUsd(m.spentUsd)} | ${fmtUsd(m.savedUsdDirect)} | ${fmtUsd(m.savedUsdAvoidCtx)} |`
    ),
  ];

  if (compare) {
    const b = compare.before;
    const a = compare.after;
    lines.push(
      "",
      `## A/B Comparison (split: ${compare.splitDate})`,
      "",
      "| Metric | Before | After |",
      "| --- | ---: | ---: |",
      `| Chats / Turns | ${b.chats} / ${b.turns} | ${a.chats} / ${a.turns} |`,
      `| Avg Ctx (tok) | ${fmtNum(b.avgCtxTok)} | ${fmtNum(a.avgCtxTok)} |`,
      `| Avg Out (tok) | ${fmtNum(b.avgOutTok)} | ${fmtNum(a.avgOutTok)} |`,
      `| Cache Hit | ${b.cacheHitPct}% | ${a.cacheHitPct}% |`,
      `| Spent / Turn | ${fmtUsd(b.spentPerTurn)} | ${fmtUsd(a.spentPerTurn)} |`,
      `| Save % | ${b.savePct}% | ${a.savePct}% |`,
      `| Fast Share | ${b.fastSharePct}% | ${a.fastSharePct}% |`,
      `| >150k Ctx Turns | ${b.over150kPct}% | ${a.over150kPct}% |`
    );
  }

  lines.push("", "_Methodology: conservative cached-rate model for avoided context rounds. USD values use estimated reference pricing._");
  return lines.join("\n");
}

function csvCell(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers, rows) {
  return [
    headers.map(csvCell).join(","),
    ...rows.map((r) => r.map(csvCell).join(",")),
  ].join("\n");
}

export function formatCsv(res, mode = "days") {
  if (mode === "projects") {
    return toCsv(
      ["project", "chats", "turns", "saved_rounds", "output_kb", "spent_usd", "saved_usd_direct", "saved_usd_avoid_ctx", "saved_usd_total", "save_pct", "baseline_calls", "agy_fast_calls", "context_mode_calls"],
      res.byProject.map((p) => [
        p.project, p.chats, p.turns, p.savedRounds, p.outputKB,
        p.spentUsd.toFixed(6), p.savedUsdDirect.toFixed(6), p.savedUsdAvoidCtx.toFixed(6), p.savedUsd.toFixed(6),
        p.roiPct.toFixed(2), p.baselineCalls, p.agyFastCalls, p.contextModeCalls,
      ])
    );
  }
  if (mode === "skills") {
    return toCsv(
      ["skill", "calls", "ops", "saved_rounds", "output_kb", "direct_tok", "compress_tok", "avoid_ctx_tok", "saved_usd_direct", "saved_usd_avoid_ctx"],
      res.bySkill.map((s) => [
        s.skill, s.calls, s.ops, s.savedRounds, s.outputKB,
        s.directTok, s.compressTok, s.avoidCtxTok, s.savedUsdDirect.toFixed(6), s.savedUsdAvoidCtx.toFixed(6),
      ])
    );
  }
  if (mode === "models") {
    return toCsv(
      ["model", "turns", "saved_rounds", "avoid_ctx_tok", "spent_usd", "saved_usd_direct", "saved_usd_avoid_ctx"],
      res.byModel.map((m) => [
        m.model, m.turns, m.savedRounds, m.avoidCtxTok,
        m.spentUsd.toFixed(6), m.savedUsdDirect.toFixed(6), m.savedUsdAvoidCtx.toFixed(6),
      ])
    );
  }
  return toCsv(
    ["day", "turns", "in_tok", "cache_tok", "out_tok", "spent_usd", "saved_usd", "baseline_calls", "agy_fast_calls", "context_mode_calls"],
    Object.entries(res.audit.byDay).map(([day, d]) => [
      day, d.turns, d.inTok, d.cacheTok, d.outTok,
      d.spentUsd.toFixed(6), d.savedUsd.toFixed(6), d.base, d.fast, d.ctx,
    ])
  );
}

export function formatJson(res) {
  return JSON.stringify(res, null, 2);
}

export function formatBudgetText(res, options = {}) {
  const topN = options.topN || 15;
  const { meta, summary, rules, topSkills, mcpServers, duplicateTools, recommendations } = res;
  const out = [];
  out.push(`Baseline Prompt Budget Audit v${meta.version} (pricing tier: ${meta.pricingTier})`);
  out.push("=".repeat(96));
  out.push(
    `Rules: ${summary.enabledRules} enabled (${summary.alwaysOnRules} always-on, ${summary.conditionalRules} conditional) -> ~${fmtNum(summary.rulesTok)} tok/turn`
  );
  out.push(
    `Skills index: ${summary.enabledSkills} enabled -> ~${fmtNum(summary.skillsIndexTok)} tok/turn`
  );
  out.push(
    `MCP servers: ${summary.mcpServers} (${summary.mcpTools} tools) -> lazy ~${fmtNum(summary.mcpLazyIndexTok)} tok | full schemas ~${fmtNum(summary.mcpFullSchemaTok)} tok`
  );
  out.push(
    `Baseline tax / turn: ~${fmtNum(summary.baselineMinTok)} tok (lazy MCP) .. ~${fmtNum(summary.baselineMaxTok)} tok (all eager)`
  );
  out.push(
    `Est. cost / 100 turns: cached ${fmtUsd(summary.costPer100TurnsCachedMin)}..${fmtUsd(summary.costPer100TurnsCachedMax)} | uncached ${fmtUsd(summary.costPer100TurnsUncachedMin)}..${fmtUsd(summary.costPer100TurnsUncachedMax)}`
  );

  if (rules.length) {
    out.push("\nRules (sorted by per-turn tokens):");
    out.push("-".repeat(86));
    out.push("Owner".padEnd(28) + "File".padEnd(24) + "Mode".padEnd(14) + "Tok/turn".padStart(10) + "Status".padStart(10));
    out.push("-".repeat(86));
    for (const r of rules.slice(0, topN)) {
      const mode = r.conditional ? "conditional" : "always-on";
      const status = r.enabled ? "enabled" : "disabled";
      out.push(
        r.owner.slice(0, 27).padEnd(28) +
        r.file.slice(0, 23).padEnd(24) +
        mode.padEnd(14) +
        fmtNum(r.promptTok).padStart(10) +
        status.padStart(10)
      );
    }
  }

  if (mcpServers.length) {
    out.push(`\nMCP Servers (top ${Math.min(topN, mcpServers.length)} of ${mcpServers.length} by full schema tokens):`);
    out.push("-".repeat(86));
    out.push("Server".padEnd(38) + "Tools".padStart(7) + "FullTok".padStart(12) + "LazyTok".padStart(10) + "Flag".padStart(12));
    out.push("-".repeat(86));
    for (const s of mcpServers.slice(0, topN)) {
      out.push(
        s.server.slice(0, 37).padEnd(38) +
        String(s.tools).padStart(7) +
        fmtNum(s.schemaTok).padStart(12) +
        fmtNum(s.lazyIndexTok).padStart(10) +
        (s.heavy ? "HEAVY" : "ok").padStart(12)
      );
    }
  }

  if (duplicateTools.length) {
    out.push(`\nDuplicate MCP Tool Names (${duplicateTools.length}):`);
    out.push("-".repeat(86));
    for (const d of duplicateTools.slice(0, 10)) {
      out.push(`  ${d.tool}: ${d.servers.join(", ")}`);
    }
  }

  if (topSkills.length) {
    out.push("\nHeaviest Skill Index Entries (top 8):");
    out.push("-".repeat(86));
    for (const sk of topSkills.slice(0, 8)) {
      out.push(
        `${sk.name.slice(0, 32).padEnd(34)} ${sk.owner.slice(0, 24).padEnd(26)} idx ~${String(sk.indexTok).padStart(4)} tok (full ~${fmtNum(sk.fullTok)} tok)`
      );
    }
  }

  if (recommendations.length) {
    out.push("\nRecommendations:");
    for (const rec of recommendations) out.push(`- ${rec}`);
  }
  out.push("Note: Token estimates use ~4 bytes/token on local config & MCP schema files (100% read-only).");
  return out.join("\n");
}

export function formatBudgetMarkdown(res, options = {}) {
  const topN = options.topN || 15;
  const { meta, summary, rules, mcpServers, recommendations } = res;
  const lines = [
    `# Baseline Prompt Budget Audit (v${meta.version})`,
    "",
    `- **Rules:** ${summary.enabledRules} enabled (${summary.alwaysOnRules} always-on) — ~${fmtNum(summary.rulesTok)} tok/turn`,
    `- **Skills index:** ${summary.enabledSkills} enabled — ~${fmtNum(summary.skillsIndexTok)} tok/turn`,
    `- **MCP:** ${summary.mcpServers} servers (${summary.mcpTools} tools) — lazy ~${fmtNum(summary.mcpLazyIndexTok)} tok / full ~${fmtNum(summary.mcpFullSchemaTok)} tok`,
    `- **Baseline tax / turn:** ~${fmtNum(summary.baselineMinTok)}..${fmtNum(summary.baselineMaxTok)} tok`,
    "",
    "## MCP Servers",
    "",
    "| Server | Tools | Full Schema Tok | Lazy Index Tok | Flag |",
    "| --- | ---: | ---: | ---: | --- |",
    ...mcpServers.slice(0, topN).map((s) => `| ${s.server} | ${s.tools} | ${fmtNum(s.schemaTok)} | ${fmtNum(s.lazyIndexTok)} | ${s.heavy ? "HEAVY" : "ok"} |`),
    "",
    "## Rules",
    "",
    "| Owner | File | Mode | Tok/turn | Status |",
    "| --- | --- | --- | ---: | --- |",
    ...rules.slice(0, topN).map((r) => `| ${r.owner} | ${r.file} | ${r.conditional ? "conditional" : "always-on"} | ${fmtNum(r.promptTok)} | ${r.enabled ? "enabled" : "disabled"} |`),
  ];
  if (recommendations.length) {
    lines.push("", "## Recommendations", "", ...recommendations.map((r) => `- ${r}`));
  }
  return lines.join("\n");
}

export function formatCacheDoctorText(res) {
  const { meta, summary, byCause, topIncidents } = res;
  const out = [];
  out.push(`Prompt Cache Doctor v${meta.version} (chats: ${summary.chats}, ${meta.period}, tz: ${meta.timezone}, ttl>=${meta.ttlGapMinutes}m)`);
  out.push("=".repeat(98));
  out.push(
    `Turns: ${fmtNum(summary.totalTurns)} | Cold starts: ${fmtNum(summary.coldStarts)} | Cache miss events: ${fmtNum(summary.missEvents)} | Wasted: ~${fmtNum(summary.totalWastedTok)} uncached tok (${fmtUsd(summary.totalWastedUsd)} extra vs cached)`
  );

  if (byCause.length) {
    out.push("\nBy Root Cause:");
    out.push("-".repeat(86));
    out.push("Cause".padEnd(28) + "Events".padStart(9) + "UncachedTok".padStart(16) + "Extra$".padStart(12) + "Share".padStart(9));
    out.push("-".repeat(86));
    for (const c of byCause) {
      out.push(
        c.cause.padEnd(28) +
        String(c.count).padStart(9) +
        fmtNum(c.wastedTok).padStart(16) +
        fmtUsd(c.wastedUsd).padStart(12) +
        `${c.sharePct.toFixed(1)}%`.padStart(9)
      );
    }
  } else {
    out.push("\nNo significant prompt cache drops detected in this range.");
  }

  if (topIncidents.length) {
    out.push("\nTop Cache-Miss Incidents:");
    out.push("-".repeat(98));
    for (const inc of topIncidents.slice(0, 8)) {
      const pLbl = inc.project.slice(0, 18).padEnd(19);
      out.push(
        `${inc.chatId}  ${pLbl} ${inc.cause.padEnd(24)} in=${fmtNum(inc.inTok).padStart(7)}  extra=${fmtUsd(inc.wastedUsd).padStart(7)}  (${inc.detail})`
      );
    }
  }
  out.push("Methodology: extra cost = uncached input_tokens * (input_rate - cached_rate) on non-first turns with cache drop (100% local, read-only).");
  return out.join("\n");
}

export function formatCacheDoctorMarkdown(res) {
  const { meta, summary, byCause, topIncidents } = res;
  const lines = [
    `# Prompt Cache Doctor (v${meta.version})`,
    "",
    `- **Period:** ${meta.period} (tz: \`${meta.timezone}\`, chats: ${summary.chats})`,
    `- **Turns:** ${fmtNum(summary.totalTurns)} | **Cold starts:** ${fmtNum(summary.coldStarts)} | **Miss events:** ${fmtNum(summary.missEvents)}`,
    `- **Estimated extra cost vs cached rate:** ${fmtUsd(summary.totalWastedUsd)} (~${fmtNum(summary.totalWastedTok)} uncached tok)`,
    "",
    "## By Root Cause",
    "",
    "| Cause | Events | Uncached Tok | Extra $ | Share |",
    "| --- | ---: | ---: | ---: | ---: |",
    ...byCause.map((c) => `| ${c.cause} | ${c.count} | ${fmtNum(c.wastedTok)} | ${fmtUsd(c.wastedUsd)} | ${c.sharePct.toFixed(1)}% |`),
  ];
  if (topIncidents.length) {
    lines.push(
      "",
      "## Top Cache-Miss Incidents",
      "",
      "| Chat | Project | Cause | Uncached Tok | Extra $ | Detail |",
      "| --- | --- | --- | ---: | ---: | --- |",
      ...topIncidents.slice(0, 8).map((i) => `| \`${i.chatId}\` | ${i.project} | ${i.cause} | ${fmtNum(i.inTok)} | ${fmtUsd(i.wastedUsd)} | ${i.detail} |`)
    );
  }
  return lines.join("\n");
}

export function formatHooksText(res) {
  const { meta, summary, hooks, findings } = res;
  const out = [];
  out.push(`Hook Guard Audit v${meta.version} (plugins with hooks: ${summary.pluginsWithHooks}, active: ${summary.activeHooks}/${summary.totalHooks})`);
  out.push("=".repeat(98));
  out.push(`Findings: ${summary.errors} error(s), ${summary.warnings} warning(s), ${summary.infos} info(s)`);

  if (hooks.length) {
    out.push("\nRegistered Hooks:");
    out.push("-".repeat(98));
    out.push("Plugin".padEnd(22) + "Event".padEnd(16) + "Matcher".padEnd(26) + "Timeout".padStart(8) + "Status".padStart(10) + "Script".padStart(12));
    out.push("-".repeat(98));
    for (const h of hooks) {
      const scriptState = h.scriptPath === null ? "inline" : (h.scriptExists ? "ok" : "MISSING");
      out.push(
        h.plugin.slice(0, 21).padEnd(22) +
        h.event.slice(0, 15).padEnd(16) +
        h.matcher.slice(0, 25).padEnd(26) +
        (h.timeout ? `${h.timeout}s` : "-").padStart(8) +
        (h.enabled ? "active" : "disabled").padStart(10) +
        scriptState.padStart(12)
      );
    }
  } else {
    out.push("\nNo hooks.json files found.");
  }

  if (findings.length) {
    out.push("\nFindings:");
    out.push("-".repeat(98));
    for (const f of findings) {
      out.push(`[${f.severity.toUpperCase()}] (${f.code}) ${f.plugin} / ${f.event}: ${f.message}`);
    }
  }
  return out.join("\n");
}

export function formatHooksMarkdown(res) {
  const { meta, summary, hooks, findings } = res;
  const lines = [
    `# Hook Guard Audit (v${meta.version})`,
    "",
    `- **Plugins with hooks:** ${summary.pluginsWithHooks} | **Active hooks:** ${summary.activeHooks}/${summary.totalHooks}`,
    `- **Findings:** ${summary.errors} error(s), ${summary.warnings} warning(s), ${summary.infos} info(s)`,
    "",
    "## Registered Hooks",
    "",
    "| Plugin | Event | Matcher | Timeout | Status | Script |",
    "| --- | --- | --- | ---: | --- | --- |",
    ...hooks.map((h) => `| ${h.plugin} | ${h.event} | \`${h.matcher}\` | ${h.timeout ? `${h.timeout}s` : "-"} | ${h.enabled ? "active" : "disabled"} | ${h.scriptPath === null ? "inline" : (h.scriptExists ? "ok" : "MISSING")} |`),
  ];
  if (findings.length) {
    lines.push("", "## Findings", "", ...findings.map((f) => `- **[${f.severity.toUpperCase()}]** \`${f.code}\` (${f.plugin} / ${f.event}): ${f.message}`));
  }
  return lines.join("\n");
}
