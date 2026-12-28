#!/usr/bin/env node
/**
 * Antigravity Conversation -> Obsidian Concise Summary + JSON Canvas (.canvas) Exporter
 * Zero-dependency Node.js (v20+) ESM script.
 */

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SKILL_DIR = path.resolve(__dirname, "..");
const CONFIG_PATH = path.join(SKILL_DIR, "config.json");
const EXAMPLE_CONFIG_PATH = path.join(SKILL_DIR, "config.example.json");
const TEMPLATE_PATH = path.join(SKILL_DIR, "resources", "note_template.md");
const DEFAULT_BRAIN_DIR = path.join(os.homedir(), ".gemini", "antigravity", "brain");

const IGNORED_TOOLS = new Set(["update_focus", "update_steps"]);
const ARTIFACT_EXTENSIONS = new Set([".md", ".png", ".jpg", ".jpeg", ".webp", ".svg", ".pdf"]);

// ---------------------------------------------------------------------------
// Config & Obsidian Vault Discovery
// ---------------------------------------------------------------------------

export function getObsidianConfigPath(platform = process.platform, env = process.env, homedir = os.homedir()) {
  if (platform === "win32") {
    const appData = env.APPDATA || path.join(homedir, "AppData", "Roaming");
    return path.join(appData, "obsidian", "obsidian.json");
  }
  if (platform === "darwin") {
    return path.join(homedir, "Library", "Application Support", "obsidian", "obsidian.json");
  }
  const xdgConfig = env.XDG_CONFIG_HOME || path.join(homedir, ".config");
  return path.join(xdgConfig, "obsidian", "obsidian.json");
}

export function detectObsidianVaults(obsidianJsonPath = getObsidianConfigPath()) {
  if (!fs.existsSync(obsidianJsonPath)) {
    return { found: false, configPath: obsidianJsonPath, vaults: [] };
  }
  try {
    const raw = fs.readFileSync(obsidianJsonPath, "utf8");
    const parsed = JSON.parse(raw);
    const vaultsObj = parsed.vaults || {};
    const vaults = Object.entries(vaultsObj).map(([id, info]) => ({
      id,
      path: info.path || "",
      exists: Boolean(info.path && fs.existsSync(info.path)),
      open: Boolean(info.open),
      ts: info.ts || 0,
    }));
    vaults.sort((a, b) => Number(b.open) - Number(a.open) || b.ts - a.ts);
    return { found: true, configPath: obsidianJsonPath, vaults };
  } catch (err) {
    return { found: false, configPath: obsidianJsonPath, error: err.message, vaults: [] };
  }
}

export function loadConfig(configPath = CONFIG_PATH, examplePath = EXAMPLE_CONFIG_PATH) {
  const defaults = {
    vaultPath: "",
    exportSubfolder: "Antigravity/Conversations",
    includeThinking: false,
    includeTranscript: false,
    maxCardChars: 320,
    updateIndex: true,
    defaultTags: ["antigravity", "antigravity/conversation"],
  };
  let base = { ...defaults };
  if (fs.existsSync(examplePath)) {
    try {
      base = { ...base, ...JSON.parse(fs.readFileSync(examplePath, "utf8")) };
    } catch {
      // ignore malformed example
    }
  }
  if (fs.existsSync(configPath)) {
    const userCfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
    return { ...base, ...userCfg };
  }
  return base;
}

export function saveVaultPath(vaultPath, configPath = CONFIG_PATH) {
  const resolved = path.resolve(vaultPath);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`Vault path does not exist or is not a directory: ${resolved}`);
  }
  const cfg = loadConfig(configPath);
  cfg.vaultPath = resolved;
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 2) + "\n", "utf8");
  return cfg;
}

// ---------------------------------------------------------------------------
// Text & Formatting Helpers
// ---------------------------------------------------------------------------

export function sanitizeFilename(name, fallback = "Antigravity Conversation") {
  const cleaned = String(name || "")
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.+$/, "");
  if (!cleaned) return fallback;
  return cleaned.length > 80 ? cleaned.slice(0, 80).trim() : cleaned;
}

export function toPosixPath(p) {
  return p.split(path.sep).join("/");
}

export function extractUserRequest(rawContent) {
  if (!rawContent) return "";
  const text = String(rawContent);
  const reqMatch = text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/i);
  const userReq = reqMatch ? reqMatch[1].trim() : "";

  let prefix = "";
  if (reqMatch) {
    const before = text.slice(0, reqMatch.index).trim();
    if (before) {
      const commentMatches = [...before.matchAll(/Comment:\s*"([^"]+)"/g)].map((m) => m[1]);
      if (/The user has approved this document\./i.test(before)) {
        prefix = "Approved artifact.";
      } else if (commentMatches.length > 0) {
        prefix = `Artifact comment: ${commentMatches.join("; ")}`;
      }
    }
  }

  if (prefix && userReq) return `${prefix}\n\n${userReq}`;
  if (userReq) return userReq;
  if (prefix) return prefix;

  return text
    .replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, "")
    .replace(/<USER_SETTINGS_CHANGE>[\s\S]*?<\/USER_SETTINGS_CHANGE>/gi, "")
    .trim();
}

export function stripJsonQuotes(val) {
  if (typeof val !== "string") return val;
  const trimmed = val.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) || (trimmed.startsWith("[") && trimmed.endsWith("]"))) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return trimmed;
    }
  }
  return trimmed;
}

export function summarizeToolCall(tc) {
  const name = tc?.name || "tool";
  const args = tc?.args || {};

  const pick = (...keys) => {
    for (const k of keys) {
      if (args[k] !== undefined && args[k] !== null && args[k] !== "") {
        return stripJsonQuotes(args[k]);
      }
    }
    return null;
  };

  if (name === "read_file" || name === "write_file" || name === "edit_file") {
    const p = pick("Path", "path");
    return p ? `\`${name}\` ${path.basename(String(p))}` : `\`${name}\``;
  }
  if (name === "run_command") {
    const summary = pick("toolSummary", "CommandLine");
    return summary ? `\`run_command\` ${String(summary).slice(0, 70)}` : `\`run_command\``;
  }
  if (name === "search_marketplace") {
    const q = pick("queries");
    const qStr = Array.isArray(q) ? q.join(", ") : String(q || "");
    return qStr ? `\`search_marketplace\` ${qStr}` : `\`search_marketplace\``;
  }
  if (name === "search_web") {
    const q = pick("query");
    return q ? `\`search_web\` ${String(q).slice(0, 70)}` : `\`search_web\``;
  }
  if (name === "ask_question") {
    const qs = pick("questions");
    const count = Array.isArray(qs) ? qs.length : 1;
    return `\`ask_question\` (${count} question${count === 1 ? "" : "s"})`;
  }
  if (name === "invoke_subagent") {
    const role = pick("Role", "TypeName");
    return role ? `\`invoke_subagent\` ${role}` : `\`invoke_subagent\``;
  }
  return `\`${name}\``;
}

export function conciseSnippet(text, maxChars = 220) {
  const oneLine = String(text || "")
    .replace(/```[\s\S]*?```/g, "[code]")
    .replace(/\s+/g, " ")
    .trim();
  if (oneLine.length <= maxChars) return oneLine;
  return oneLine.slice(0, maxChars).trimEnd() + "…";
}

export function estimateCardHeight(text, width = 560, minHeight = 120, maxHeight = 420) {
  const charsPerLine = Math.max(24, Math.floor((width - 48) / 8.0));
  const lines = String(text || "").split(/\r?\n/);
  let visualLines = 0;
  for (const line of lines) {
    visualLines += Math.max(1, Math.ceil(line.length / charsPerLine));
  }
  const estimated = Math.round(visualLines * 24 + 56);
  return Math.max(minHeight, Math.min(maxHeight, estimated));
}

export function normalizeTags(defaultTags = [], extraTags = []) {
  const seen = new Set();
  const result = [];
  for (const raw of [...defaultTags, ...extraTags]) {
    const cleaned = String(raw || "")
      .trim()
      .replace(/^#+/, "")
      .replace(/\s+/g, "-")
      .toLowerCase();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
    }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Transcript & Artifact Parsing
// ---------------------------------------------------------------------------

function readJsonlLines(filePath) {
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, "utf8");
  const rows = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      rows.push(JSON.parse(trimmed));
    } catch {
      // skip malformed line
    }
  }
  return rows;
}

export function parseTranscript(transcriptPath, fullTranscriptPath = null) {
  const compactSteps = readJsonlLines(transcriptPath);
  let fullByStep = null;

  const getFullContent = (stepIndex) => {
    if (fullByStep === null) {
      fullByStep = new Map();
      if (fullTranscriptPath && fs.existsSync(fullTranscriptPath)) {
        for (const row of readJsonlLines(fullTranscriptPath)) {
          fullByStep.set(row.step_index, row);
        }
      }
    }
    return fullByStep.get(stepIndex);
  };

  const turns = [];
  let currentTurn = null;
  let primaryModel = "";
  let firstTimestamp = "";
  let totalToolCalls = 0;

  for (const step of compactSteps) {
    if (!firstTimestamp && step.created_at) {
      firstTimestamp = step.created_at;
    }

    if (step.type === "USER_INPUT") {
      let rawContent = step.content || "";
      if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes("content")) {
        const full = getFullContent(step.step_index);
        if (full?.content) rawContent = full.content;
      }
      const promptText = extractUserRequest(rawContent);
      currentTurn = {
        index: turns.length + 1,
        timestamp: step.created_at || "",
        prompt: promptText || "(Empty user input)",
        tools: [],
        responses: [],
        thinking: [],
        writtenFiles: [],
      };
      turns.push(currentTurn);
      continue;
    }

    if (step.type === "PLANNER_RESPONSE") {
      if (!currentTurn) {
        currentTurn = {
          index: turns.length + 1,
          timestamp: step.created_at || "",
          prompt: "(System / Initial Turn)",
          tools: [],
          responses: [],
          thinking: [],
          writtenFiles: [],
        };
        turns.push(currentTurn);
      }
      if (!primaryModel && step.model) {
        primaryModel = step.model;
      }
      if (step.thinking) {
        currentTurn.thinking.push(String(step.thinking).trim());
      }
      if (Array.isArray(step.tool_calls)) {
        for (const tc of step.tool_calls) {
          if (IGNORED_TOOLS.has(tc.name)) continue;
          totalToolCalls += 1;
          currentTurn.tools.push(summarizeToolCall(tc));
          if (tc.name === "write_file" || tc.name === "edit_file") {
            const p = stripJsonQuotes(tc.args?.Path || tc.args?.path || "");
            if (p) currentTurn.writtenFiles.push(path.basename(String(p)));
          }
        }
      }
      if (step.content) {
        let content = step.content;
        if (Array.isArray(step.truncated_fields) && step.truncated_fields.includes("content")) {
          const full = getFullContent(step.step_index);
          if (full?.content) content = full.content;
        }
        const cleaned = String(content).trim();
        if (cleaned) currentTurn.responses.push(cleaned);
      }
    }
  }

  for (const turn of turns) {
    turn.response = turn.responses.join("\n\n").trim();
  }

  return {
    turns,
    model: primaryModel || "unknown",
    createdAt: firstTimestamp || new Date().toISOString(),
    totalToolCalls,
  };
}

export function discoverArtifacts(convDir) {
  if (!fs.existsSync(convDir)) return [];
  const entries = fs.readdirSync(convDir, { withFileTypes: true });
  const artifacts = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (entry.name.startsWith(".")) continue;
    if (entry.name.endsWith(".resolved") || /\.resolved\.\d+$/.test(entry.name)) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!ARTIFACT_EXTENSIONS.has(ext)) continue;
    artifacts.push({
      name: entry.name,
      sourcePath: path.join(convDir, entry.name),
    });
  }
  artifacts.sort((a, b) => a.name.localeCompare(b.name));
  return artifacts;
}

export function listLocalConversations(brainDir = DEFAULT_BRAIN_DIR, limit = 15) {
  if (!fs.existsSync(brainDir)) return [];
  const entries = fs.readdirSync(brainDir, { withFileTypes: true });
  const results = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const convId = entry.name;
    const transcriptPath = path.join(brainDir, convId, ".system_generated", "logs", "transcript.jsonl");
    if (!fs.existsSync(transcriptPath)) continue;

    const stat = fs.statSync(transcriptPath);
    const steps = readJsonlLines(transcriptPath);
    let firstPrompt = "";
    let turnCount = 0;
    for (const s of steps) {
      if (s.type === "USER_INPUT") {
        turnCount += 1;
        if (!firstPrompt) {
          firstPrompt = extractUserRequest(s.content || "").replace(/\s+/g, " ").slice(0, 100);
        }
      }
    }
    results.push({
      conversationId: convId,
      updatedAt: stat.mtime.toISOString(),
      turns: turnCount,
      preview: firstPrompt || "(no prompt preview)",
    });
  }

  results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Auto-Condensed Fallback Summary (when --summary-json is omitted)
// ---------------------------------------------------------------------------

export function buildAutoSummary(parsed, { title = "", artifacts = [], maxCardChars = 320 } = {}) {
  const turns = parsed.turns || [];
  const firstPrompt = conciseSnippet(turns[0]?.prompt || "Antigravity conversation", 140);
  const lastResp = conciseSnippet(turns[turns.length - 1]?.response || "", 160);
  const tldr = lastResp ? `${firstPrompt} — Outcome: ${lastResp}` : firstPrompt;

  // Group turns into at most 6 compact phases so long chats stay scannable
  const maxPhases = 6;
  const chunkSize = Math.max(1, Math.ceil(turns.length / maxPhases));
  const phases = [];

  for (let i = 0; i < turns.length; i += chunkSize) {
    const slice = turns.slice(i, i + chunkSize);
    const startIdx = slice[0].index;
    const endIdx = slice[slice.length - 1].index;
    const turnLabel = startIdx === endIdx ? `Turn ${startIdx}` : `Turns ${startIdx}–${endIdx}`;
    const phaseNum = phases.length + 1;
    const written = [...new Set(slice.flatMap((t) => t.writtenFiles || []))];
    const matchedArtifacts = artifacts.filter((a) => written.includes(a.name)).map((a) => a.name);

    const highlights = [];
    for (const t of slice) {
      if (t.response) {
        highlights.push(conciseSnippet(t.response, Math.min(130, Math.floor(maxCardChars / 2))));
      }
    }
    if (written.length > 0) {
      highlights.push(`Updated: ${written.slice(0, 4).join(", ")}`);
    }

    phases.push({
      title: `${phaseNum}. ${conciseSnippet(slice[0].prompt.replace(/^\/\w+\s*/, ""), 48)}`,
      turns: turnLabel,
      summary: conciseSnippet(slice[0].prompt, 160),
      highlights: highlights.slice(0, 3),
      artifacts: matchedArtifacts,
    });
  }

  return {
    title:
      title ||
      (turns[0]?.prompt || "Antigravity Conversation")
        .split(/\r?\n/)[0]
        .replace(/^\/\w+\s*/, "")
        .slice(0, 60),
    summary: conciseSnippet(tldr, 260),
    decisions: [],
    phases,
    nextSteps: [],
    tags: [],
  };
}

// ---------------------------------------------------------------------------
// JSON Canvas 1.0 Generator (v2 Concise At-a-Glance Milestone Board)
// ---------------------------------------------------------------------------

export function buildSummaryCanvas({
  title,
  summary,
  tldr,
  date,
  model,
  turnCount,
  phases = [],
  decisions = [],
  nextSteps = [],
  artifacts = [],
  noteTitle,
  tags = [],
}) {
  const nodes = [];
  const edges = [];

  const summaryText = summary || tldr || "";
  const MAIN_X = 0;
  const MAIN_W = 560;
  const LEFT_W = 380;
  const LEFT_X = MAIN_X - LEFT_W - 150;
  const RIGHT_X = MAIN_X + MAIN_W + 160;
  const RIGHT_W = 340;
  const GAP_Y = 110;

  // 1. Executive Summary Header Card
  const tagLine = tags.map((t) => `#${t}`).join(" ");
  const headerLines = [
    `# 🧭 ${title}`,
    `📅 ${date} · 🤖 \`${model}\` · 💬 ${turnCount} turns → ${phases.length} phases`,
    summaryText ? `**Summary:** ${summaryText}` : "",
    tagLine,
    `📄 Full Summary: [[${noteTitle}]]`,
  ].filter(Boolean);
  const headerText = headerLines.join("\n\n");
  const headerH = estimateCardHeight(headerText, MAIN_W, 170, 320);

  nodes.push({
    id: "node-header",
    type: "text",
    x: MAIN_X,
    y: 0,
    width: MAIN_W,
    height: headerH,
    text: headerText,
  });

  // 2. Key Decisions Card (Left Branch, Orange = "2")
  if (decisions.length > 0) {
    const decText = `### 💡 Key Decisions\n\n${decisions.map((d) => `- ${d}`).join("\n")}`;
    const decH = estimateCardHeight(decText, LEFT_W, 140, 420);
    nodes.push({
      id: "node-decisions",
      type: "text",
      x: LEFT_X,
      y: 0,
      width: LEFT_W,
      height: decH,
      color: "2",
      text: decText,
    });
    edges.push({
      id: "edge-header-decisions",
      fromNode: "node-header",
      fromSide: "left",
      toNode: "node-decisions",
      toSide: "right",
      label: "decisions",
    });
  }

  // 3. Milestone / Phase Spine (Cyan = "5", Final Phase = Green "4")
  let cursorY = headerH + GAP_Y;
  let prevNodeId = "node-header";
  const artifactTargets = new Map();

  phases.forEach((phase, idx) => {
    const phaseId = `phase-${idx + 1}`;
    const isFinal = idx === phases.length - 1;
    const heading = phase.turns ? `### ${phase.title} *(${phase.turns})*` : `### ${phase.title}`;
    const bullets = (phase.highlights || []).map((h) => `- ${h}`).join("\n");
    const bodyParts = [heading, phase.summary || "", bullets].filter(Boolean);
    const bodyText = bodyParts.join("\n\n");
    const phaseH = estimateCardHeight(bodyText, MAIN_W, 130, 340);

    nodes.push({
      id: phaseId,
      type: "text",
      x: MAIN_X,
      y: cursorY,
      width: MAIN_W,
      height: phaseH,
      color: isFinal ? "4" : "5",
      text: bodyText,
    });

    edges.push({
      id: `edge-${prevNodeId}-${phaseId}`,
      fromNode: prevNodeId,
      fromSide: "bottom",
      toNode: phaseId,
      toSide: "top",
    });

    for (const artName of phase.artifacts || []) {
      artifactTargets.set(artName, phaseId);
    }

    prevNodeId = phaseId;
    cursorY += phaseH + GAP_Y;
  });

  // 4. Next Steps Card (Bottom, Yellow = "3")
  if (nextSteps.length > 0) {
    const nextText = `### ➡️ Next Steps\n\n${nextSteps.map((s) => `- [ ] ${s}`).join("\n")}`;
    const nextH = estimateCardHeight(nextText, MAIN_W, 120, 300);
    nodes.push({
      id: "node-next-steps",
      type: "text",
      x: MAIN_X,
      y: cursorY,
      width: MAIN_W,
      height: nextH,
      color: "3",
      text: nextText,
    });
    edges.push({
      id: `edge-${prevNodeId}-next-steps`,
      fromNode: prevNodeId,
      fromSide: "bottom",
      toNode: "node-next-steps",
      toSide: "top",
      label: "next",
    });
  }

  // 5. Compact Artifact Link Cards (Right Branch, Purple = "6")
  // Group artifacts by their source phase/node so the right column stays crisp and clickable
  const groupedArtifacts = new Map();
  for (const art of artifacts) {
    const sourceNodeId = artifactTargets.get(art.name) || "node-header";
    if (!groupedArtifacts.has(sourceNodeId)) groupedArtifacts.set(sourceNodeId, []);
    groupedArtifacts.get(sourceNodeId).push(art);
  }

  let artifactY = 0;
  let artGroupIdx = 0;
  for (const [sourceNodeId, groupArts] of groupedArtifacts.entries()) {
    const artNodeId = `artifacts-${artGroupIdx++}`;
    const sourceNode = nodes.find((n) => n.id === sourceNodeId);
    const desiredY = sourceNode ? Math.max(artifactY, sourceNode.y) : artifactY;

    const heading = groupArts.length === 1 ? "### 📄 Artifact" : `### 📄 Artifacts (${groupArts.length})`;
    const links = groupArts.map((a) => `- [[${a.vaultRelativePath}|${a.name}]]`).join("\n");
    const artText = `${heading}\n\n${links}`;
    const artH = estimateCardHeight(artText, RIGHT_W, 110, 240);

    nodes.push({
      id: artNodeId,
      type: "text",
      x: RIGHT_X,
      y: desiredY,
      width: RIGHT_W,
      height: artH,
      color: "6",
      text: artText,
    });

    edges.push({
      id: `edge-${sourceNodeId}-${artNodeId}`,
      fromNode: sourceNodeId,
      fromSide: "right",
      toNode: artNodeId,
      toSide: "left",
      label: groupArts.length === 1 ? "artifact" : "artifacts",
    });

    artifactY = desiredY + artH + 72;
  }

  return { nodes, edges };
}

// ---------------------------------------------------------------------------
// Concise Markdown Note & Central _Index.md Generator
// ---------------------------------------------------------------------------

export function renderMarkdownNote({
  templatePath = TEMPLATE_PATH,
  title,
  summary,
  tldr,
  conversationId,
  date,
  exportedAt,
  model,
  turns = [],
  phases = [],
  decisions = [],
  nextSteps = [],
  canvasFilename,
  artifacts = [],
  tags = [],
  includeTranscript = false,
  includeThinking = false,
}) {
  const template = fs.readFileSync(templatePath, "utf8");
  const summaryText = summary || tldr || "Concise summary of this Antigravity conversation.";
  const tagsYaml = tags.map((t) => `  - ${t}`).join("\n");
  const artifactsInline =
    artifacts.length > 0
      ? artifacts.map((a) => `[[artifacts/${a.name}|${a.name}]]`).join(", ")
      : "None";

  const decisionsSection =
    decisions.length > 0
      ? `## Key Decisions\n\n${decisions.map((d) => `- ${d}`).join("\n")}`
      : "";

  const phasesMarkdown = phases
    .map((p) => {
      const heading = p.turns ? `### ${p.title} *(${p.turns})*` : `### ${p.title}`;
      const lines = [heading];
      if (p.summary) lines.push("", p.summary);
      if (Array.isArray(p.highlights) && p.highlights.length > 0) {
        lines.push("", ...p.highlights.map((h) => `- ${h}`));
      }
      if (Array.isArray(p.artifacts) && p.artifacts.length > 0) {
        const links = p.artifacts.map((a) => `[[artifacts/${a}|${a}]]`).join(", ");
        lines.push("", `**Artifacts:** ${links}`);
      }
      return lines.join("\n");
    })
    .join("\n\n");

  const nextStepsSection =
    nextSteps.length > 0
      ? `## Next Steps\n\n${nextSteps.map((s) => `- [ ] ${s}`).join("\n")}`
      : "";

  let transcriptSection = "";
  if (includeTranscript && turns.length > 0) {
    const rawTurns = turns.map((turn) => {
      const parts = [`#### Turn ${turn.index}`, "", `**Prompt:** ${turn.prompt}`];
      if (turn.tools.length > 0) {
        parts.push("", `> [!abstract]- Actions (${turn.tools.length})`);
        for (const toolLine of turn.tools) parts.push(`> - ${toolLine}`);
      }
      if (includeThinking && turn.thinking.length > 0) {
        parts.push("", `> [!note]- Thinking`);
        for (const th of turn.thinking) {
          for (const l of th.split(/\r?\n/)) parts.push(`> ${l}`);
        }
      }
      if (turn.response) {
        parts.push("", `**Response:** ${turn.response}`);
      }
      return parts.join("\n");
    });
    transcriptSection = `\n---\n\n## Raw Transcript\n\n${rawTurns.join("\n\n---\n\n")}\n`;
  }

  const replacements = {
    "{{title}}": title.replace(/"/g, '\\"'),
    "{{summary}}": summaryText,
    "{{tldr}}": summaryText,
    "{{conversation_id}}": conversationId,
    "{{date}}": date,
    "{{exported_at}}": exportedAt,
    "{{model}}": model,
    "{{turns}}": String(turns.length),
    "{{phases_count}}": String(phases.length),
    "{{canvas_filename}}": canvasFilename,
    "{{tags_yaml}}": tagsYaml,
    "{{artifacts_inline}}": artifactsInline,
    "{{decisions_section}}": decisionsSection,
    "{{phases_markdown}}": phasesMarkdown,
    "{{next_steps_section}}": nextStepsSection,
    "{{transcript_section}}": transcriptSection,
  };

  let output = template;
  for (const [token, val] of Object.entries(replacements)) {
    output = output.split(token).join(val);
  }
  return output.replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}

export function updateIndexFile(indexPath, entry) {
  const header = [
    "---",
    "type: antigravity-index",
    "tags:",
    "  - antigravity",
    "  - antigravity/index",
    "---",
    "",
    "# Antigravity Conversations Index",
    "",
    "| Date | Conversation | Canvas | Summary | Tags |",
    "| :--- | :--- | :--- | :--- | :--- |",
  ].join("\n");

  const tagStr = entry.tags.map((t) => `#${t}`).join(" ");
  const summaryCell = conciseSnippet(entry.summary || entry.tldr || "", 110).replace(/\|/g, "\\|");
  const marker = `<!-- id:${entry.conversationId} -->`;
  const newRow = `| ${entry.date} | [[${entry.noteLink}\\|${entry.title}]] ${marker} | [[${entry.canvasLink}\\|Canvas]] | ${summaryCell} | ${tagStr} |`;

  if (!fs.existsSync(indexPath)) {
    fs.mkdirSync(path.dirname(indexPath), { recursive: true });
    fs.writeFileSync(indexPath, `${header}\n${newRow}\n`, "utf8");
    return indexPath;
  }

  const existing = fs.readFileSync(indexPath, "utf8");
  const lines = existing.split(/\r?\n/);

  // Upgrade older headers to Summary header if present
  const updatedLines = lines.map((l) => {
    if (
      l === "| Date | Conversation | Canvas | Model | Turns | Tags |" ||
      l === "| Date | Conversation | Canvas | TL;DR | Tags |"
    ) {
      return "| Date | Conversation | Canvas | Summary | Tags |";
    }
    if (l === "| :--- | :--- | :--- | :--- | :---: | :--- |") {
      return "| :--- | :--- | :--- | :--- | :--- |";
    }
    return l;
  });

  const existingIdx = updatedLines.findIndex((l) => l.includes(marker));
  if (existingIdx !== -1) {
    updatedLines[existingIdx] = newRow;
    fs.writeFileSync(indexPath, updatedLines.join("\n").trimEnd() + "\n", "utf8");
  } else {
    fs.writeFileSync(indexPath, updatedLines.join("\n").trimEnd() + "\n" + newRow + "\n", "utf8");
  }
  return indexPath;
}

// ---------------------------------------------------------------------------
// Main Export Orchestrator
// ---------------------------------------------------------------------------

export function exportConversation({
  conversationId,
  title = "",
  extraTags = [],
  summaryData = null,
  includeTranscript = null,
  vaultPath = "",
  exportSubfolder = "",
  brainDir = DEFAULT_BRAIN_DIR,
  configPath = CONFIG_PATH,
  templatePath = TEMPLATE_PATH,
  dryRun = false,
}) {
  if (!conversationId) {
    throw new Error("Missing conversation ID. Pass --conversation-id <id> or set ANTIGRAVITY_CONVERSATION_ID.");
  }

  const cfg = loadConfig(configPath);
  const resolvedVault = vaultPath || cfg.vaultPath;
  if (!resolvedVault && !dryRun) {
    throw new Error(
      "No Obsidian vaultPath configured. Run --detect-vaults and --set-vault <path>, or pass --vault <path>."
    );
  }

  const convDir = path.join(brainDir, conversationId);
  const transcriptPath = path.join(convDir, ".system_generated", "logs", "transcript.jsonl");
  const fullTranscriptPath = path.join(convDir, ".system_generated", "logs", "transcript_full.jsonl");

  if (!fs.existsSync(transcriptPath)) {
    throw new Error(`Transcript not found at: ${transcriptPath}`);
  }

  const parsed = parseTranscript(transcriptPath, fullTranscriptPath);
  const date = parsed.createdAt.slice(0, 10);
  const exportedAt = new Date().toISOString();
  const rawArtifacts = discoverArtifacts(convDir);

  const summary = summaryData
    ? {
        title: title || summaryData.title || "",
        summary: summaryData.summary || summaryData.tldr || "",
        decisions: Array.isArray(summaryData.decisions) ? summaryData.decisions : [],
        phases: Array.isArray(summaryData.phases) ? summaryData.phases : [],
        nextSteps: Array.isArray(summaryData.nextSteps) ? summaryData.nextSteps : [],
        tags: Array.isArray(summaryData.tags) ? summaryData.tags : [],
      }
    : buildAutoSummary(parsed, {
        title,
        artifacts: rawArtifacts,
        maxCardChars: cfg.maxCardChars || 320,
      });

  const safeTitle = sanitizeFilename(summary.title || title, `Conversation ${conversationId.slice(0, 8)}`);
  const subfolder = exportSubfolder || cfg.exportSubfolder || "Antigravity/Conversations";
  const folderName = `${date} - ${safeTitle}`;
  const noteFilename = `${safeTitle}.md`;
  const canvasFilename = `${safeTitle}.canvas`;

  const tags = normalizeTags(cfg.defaultTags, [...(summary.tags || []), ...extraTags]);
  const artifacts = rawArtifacts.map((art) => ({
    ...art,
    vaultRelativePath: toPosixPath(path.join(subfolder, folderName, "artifacts", art.name)),
  }));

  const canvasData = buildSummaryCanvas({
    title: safeTitle,
    summary: summary.summary,
    date,
    model: parsed.model,
    turnCount: parsed.turns.length,
    phases: summary.phases,
    decisions: summary.decisions,
    nextSteps: summary.nextSteps,
    artifacts,
    noteTitle: safeTitle,
    tags,
  });

  const shouldIncludeTranscript =
    includeTranscript !== null ? Boolean(includeTranscript) : Boolean(cfg.includeTranscript);

  const markdownContent = renderMarkdownNote({
    templatePath,
    title: safeTitle,
    summary: summary.summary,
    conversationId,
    date,
    exportedAt,
    model: parsed.model,
    turns: parsed.turns,
    phases: summary.phases,
    decisions: summary.decisions,
    nextSteps: summary.nextSteps,
    canvasFilename,
    artifacts,
    tags,
    includeTranscript: shouldIncludeTranscript,
    includeThinking: Boolean(cfg.includeThinking),
  });

  const result = {
    conversationId,
    title: safeTitle,
    date,
    model: parsed.model,
    turns: parsed.turns.length,
    phases: summary.phases.length,
    decisions: summary.decisions.length,
    nextSteps: summary.nextSteps.length,
    usedSummaryJson: Boolean(summaryData),
    includeTranscript: shouldIncludeTranscript,
    tags,
    nodeCount: canvasData.nodes.length,
    edgeCount: canvasData.edges.length,
    artifactCount: artifacts.length,
    dryRun,
  };

  if (dryRun) {
    return result;
  }

  const exportDir = path.join(resolvedVault, subfolder, folderName);
  fs.mkdirSync(exportDir, { recursive: true });

  const notePath = path.join(exportDir, noteFilename);
  const canvasPath = path.join(exportDir, canvasFilename);
  fs.writeFileSync(notePath, markdownContent, "utf8");
  fs.writeFileSync(canvasPath, JSON.stringify(canvasData, null, 2) + "\n", "utf8");

  const copiedArtifacts = [];
  if (artifacts.length > 0) {
    const artDir = path.join(exportDir, "artifacts");
    fs.mkdirSync(artDir, { recursive: true });
    for (const art of artifacts) {
      const dest = path.join(artDir, art.name);
      fs.copyFileSync(art.sourcePath, dest);
      copiedArtifacts.push(dest);
    }
  }

  let indexPath = null;
  if (cfg.updateIndex !== false) {
    indexPath = updateIndexFile(path.join(resolvedVault, subfolder, "_Index.md"), {
      conversationId,
      date,
      title: safeTitle,
      summary: summary.summary,
      tags,
      noteLink: toPosixPath(path.join(folderName, safeTitle)),
      canvasLink: toPosixPath(path.join(folderName, canvasFilename)),
    });
  }

  return {
    ...result,
    exportDir,
    notePath,
    canvasPath,
    indexPath,
    artifactPaths: copiedArtifacts,
  };
}

// ---------------------------------------------------------------------------
// CLI Entrypoint
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--detect-vaults") opts.detectVaults = true;
    else if (arg === "--dry-run") opts.dryRun = true;
    else if (arg === "--include-transcript") opts.includeTranscript = true;
    else if (arg === "--list") {
      const next = argv[i + 1];
      if (next && !next.startsWith("--") && /^\d+$/.test(next)) {
        opts.list = Number(next);
        i++;
      } else {
        opts.list = 15;
      }
    } else if (arg === "--set-vault") opts.setVault = argv[++i];
    else if (arg === "--conversation-id") opts.conversationId = argv[++i];
    else if (arg === "--summary-json") opts.summaryJson = argv[++i];
    else if (arg === "--title") opts.title = argv[++i];
    else if (arg === "--tags") opts.tags = argv[++i];
    else if (arg === "--vault") opts.vault = argv[++i];
    else if (arg === "--subfolder") opts.subfolder = argv[++i];
    else if (arg === "--help" || arg === "-h") opts.help = true;
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (opts.help) {
    console.log(`Usage: node export_conversation.mjs [options]
  --detect-vaults              Discover local Obsidian vaults from obsidian.json
  --set-vault <path>           Save default Obsidian vault path into config.json
  --list [limit]               List recent local Antigravity conversations
  --conversation-id <id>       Conversation ID (defaults to ANTIGRAVITY_CONVERSATION_ID)
  --summary-json <path>        Path to concise structured summary JSON (recommended)
  --title <title>              Custom title override
  --tags <tag1,tag2>           Comma-separated topic tags to add
  --include-transcript         Append raw turn-by-turn transcript to Markdown note
  --vault <path>               Override Obsidian vault path
  --subfolder <rel/path>       Override export subfolder (default: Antigravity/Conversations)
  --dry-run                    Parse and print stats without writing files`);
    return;
  }

  if (opts.detectVaults) {
    console.log(JSON.stringify(detectObsidianVaults(), null, 2));
    return;
  }

  if (opts.setVault) {
    const updated = saveVaultPath(opts.setVault);
    console.log(JSON.stringify({ saved: true, configPath: CONFIG_PATH, config: updated }, null, 2));
    return;
  }

  if (opts.list !== undefined) {
    console.log(JSON.stringify(listLocalConversations(DEFAULT_BRAIN_DIR, opts.list), null, 2));
    return;
  }

  let summaryData = null;
  if (opts.summaryJson) {
    summaryData = JSON.parse(fs.readFileSync(opts.summaryJson, "utf8"));
  }

  const conversationId = opts.conversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || "";
  const extraTags = opts.tags ? opts.tags.split(",").map((s) => s.trim()).filter(Boolean) : [];

  const summary = exportConversation({
    conversationId,
    title: opts.title || "",
    extraTags,
    summaryData,
    includeTranscript: opts.includeTranscript ? true : null,
    vaultPath: opts.vault || "",
    exportSubfolder: opts.subfolder || "",
    dryRun: Boolean(opts.dryRun),
  });
  console.log(JSON.stringify(summary, null, 2));
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  try {
    main();
  } catch (err) {
    console.error(`Error: ${err.message}`);
    process.exit(1);
  }
}
