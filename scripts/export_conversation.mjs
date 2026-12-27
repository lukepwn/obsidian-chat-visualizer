#!/usr/bin/env node
/**
 * Antigravity Conversation -> Obsidian Markdown + JSON Canvas (.canvas) Exporter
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
    maxCardChars: 900,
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

  // Preserve artifact comments or approval notes that appear before <USER_REQUEST>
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

  // Fallback: strip known metadata tags if no <USER_REQUEST> wrapper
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

export function truncateForCard(text, maxChars = 900) {
  const clean = String(text || "").trim();
  if (clean.length <= maxChars) return clean;
  return clean.slice(0, maxChars).trimEnd() + "\n\n… *(truncated — see full note)*";
}

export function estimateCardHeight(text, width = 520, minHeight = 120, maxHeight = 560) {
  const charsPerLine = Math.max(24, Math.floor((width - 48) / 8.2));
  const lines = String(text || "").split(/\r?\n/);
  let visualLines = 0;
  for (const line of lines) {
    visualLines += Math.max(1, Math.ceil(line.length / charsPerLine));
  }
  const estimated = Math.round(visualLines * 24 + 58);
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
// JSON Canvas 1.0 Generator (Vertical Top-to-Bottom Timeline)
// ---------------------------------------------------------------------------

export function buildCanvas({
  title,
  conversationId,
  date,
  model,
  turns,
  totalToolCalls,
  artifacts = [],
  noteTitle,
  tags = [],
  maxCardChars = 900,
}) {
  const nodes = [];
  const edges = [];

  const MAIN_X = 0;
  const MAIN_W = 520;
  const ACTIONS_W = 480;
  const ACTIONS_X = MAIN_X + Math.round((MAIN_W - ACTIONS_W) / 2);
  const ARTIFACT_X = MAIN_X + MAIN_W + 120;
  const ARTIFACT_W = 440;
  const ARTIFACT_H = 380;
  const GROUP_PAD_X = 36;
  const GROUP_PAD_TOP = 44;
  const GROUP_PAD_BOTTOM = 28;
  const NODE_GAP_Y = 36;
  const TURN_GAP_Y = 72;

  const tagLine = tags.map((t) => `#${t}`).join(" ");
  const headerText = [
    `# ${title}`,
    `📅 ${date} · 🤖 \`${model}\` · 💬 ${turns.length} turns · 🔧 ${totalToolCalls} tools`,
    tagLine ? `${tagLine}` : "",
    `📄 Full Note: [[${noteTitle}]]`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const headerH = estimateCardHeight(headerText, MAIN_W, 150, 260);
  nodes.push({
    id: "node-header",
    type: "text",
    x: MAIN_X,
    y: 0,
    width: MAIN_W,
    height: headerH,
    text: headerText,
  });

  let cursorY = headerH + TURN_GAP_Y;
  let prevSpineNodeId = "node-header";
  const artifactLinkTargets = new Map(); // artifactName -> nodeId

  for (const turn of turns) {
    const groupTopY = cursorY;
    let innerY = groupTopY + GROUP_PAD_TOP;

    // 1. User Prompt Card (Cyan = "5")
    const promptId = `t${turn.index}-prompt`;
    const promptBody = `### 👤 Prompt ${turn.index}\n\n${truncateForCard(turn.prompt, maxCardChars)}`;
    const promptH = estimateCardHeight(promptBody, MAIN_W, 120, 440);
    nodes.push({
      id: promptId,
      type: "text",
      x: MAIN_X,
      y: innerY,
      width: MAIN_W,
      height: promptH,
      color: "5",
      text: promptBody,
    });

    edges.push({
      id: `edge-${prevSpineNodeId}-${promptId}`,
      fromNode: prevSpineNodeId,
      fromSide: "bottom",
      toNode: promptId,
      toSide: "top",
    });

    let lastTurnNodeId = promptId;
    innerY += promptH;

    // 2. Grouped Actions Card (Yellow = "3")
    if (turn.tools.length > 0) {
      innerY += NODE_GAP_Y;
      const actionsId = `t${turn.index}-actions`;
      const shownTools = turn.tools.slice(0, 12).map((t) => `- ${t}`);
      if (turn.tools.length > 12) {
        shownTools.push(`- *… and ${turn.tools.length - 12} more tool calls*`);
      }
      const actionsBody = `### 🔧 Actions (${turn.tools.length})\n\n${shownTools.join("\n")}`;
      const actionsH = estimateCardHeight(actionsBody, ACTIONS_W, 110, 400);
      nodes.push({
        id: actionsId,
        type: "text",
        x: ACTIONS_X,
        y: innerY,
        width: ACTIONS_W,
        height: actionsH,
        color: "3",
        text: actionsBody,
      });

      edges.push({
        id: `edge-${lastTurnNodeId}-${actionsId}`,
        fromNode: lastTurnNodeId,
        fromSide: "bottom",
        toNode: actionsId,
        toSide: "top",
        label: "actions",
      });

      lastTurnNodeId = actionsId;
      innerY += actionsH;
    }

    // 3. Assistant Response Card (Green = "4")
    if (turn.response) {
      innerY += NODE_GAP_Y;
      const respId = `t${turn.index}-response`;
      const respBody = `### 🤖 Response ${turn.index}\n\n${truncateForCard(turn.response, maxCardChars)}`;
      const respH = estimateCardHeight(respBody, MAIN_W, 120, 520);
      nodes.push({
        id: respId,
        type: "text",
        x: MAIN_X,
        y: innerY,
        width: MAIN_W,
        height: respH,
        color: "4",
        text: respBody,
      });

      edges.push({
        id: `edge-${lastTurnNodeId}-${respId}`,
        fromNode: lastTurnNodeId,
        fromSide: "bottom",
        toNode: respId,
        toSide: "top",
        label: "response",
      });

      lastTurnNodeId = respId;
      innerY += respH;
    }

    // Track which turn produced which artifact
    for (const writtenName of turn.writtenFiles) {
      artifactLinkTargets.set(writtenName, lastTurnNodeId);
    }

    // Wrap the turn in a visual Group node (inserted before children so it renders behind them)
    const groupHeight = innerY - groupTopY + GROUP_PAD_BOTTOM;
    const groupNode = {
      id: `group-t${turn.index}`,
      type: "group",
      x: MAIN_X - GROUP_PAD_X,
      y: groupTopY,
      width: MAIN_W + GROUP_PAD_X * 2,
      height: groupHeight,
      label: `Turn ${turn.index}`,
    };
    // Insert group node right before this turn's prompt node
    const promptIdx = nodes.findIndex((n) => n.id === promptId);
    nodes.splice(promptIdx, 0, groupNode);

    prevSpineNodeId = lastTurnNodeId;
    cursorY = groupTopY + groupHeight + TURN_GAP_Y;
  }

  // 4. Artifact File Nodes branching to the right (Purple = "6")
  let artifactY = 0;
  artifacts.forEach((art, idx) => {
    const artNodeId = `artifact-${idx}`;
    const sourceNodeId = artifactLinkTargets.get(art.name) || "node-header";
    const sourceNode = nodes.find((n) => n.id === sourceNodeId);
    const desiredY = sourceNode ? Math.max(artifactY, sourceNode.y) : artifactY;

    nodes.push({
      id: artNodeId,
      type: "file",
      file: art.vaultRelativePath,
      x: ARTIFACT_X,
      y: desiredY,
      width: ARTIFACT_W,
      height: ARTIFACT_H,
      color: "6",
    });

    edges.push({
      id: `edge-${sourceNodeId}-${artNodeId}`,
      fromNode: sourceNodeId,
      fromSide: "right",
      toNode: artNodeId,
      toSide: "left",
      label: "artifact",
    });

    artifactY = desiredY + ARTIFACT_H + 48;
  });

  return { nodes, edges };
}

// ---------------------------------------------------------------------------
// Markdown Note & Central _Index.md Generator
// ---------------------------------------------------------------------------

export function renderMarkdownNote({
  templatePath = TEMPLATE_PATH,
  title,
  conversationId,
  date,
  exportedAt,
  model,
  turns,
  totalToolCalls,
  canvasFilename,
  artifacts = [],
  tags = [],
  includeThinking = false,
}) {
  const template = fs.readFileSync(templatePath, "utf8");
  const tagsYaml = tags.map((t) => `  - ${t}`).join("\n");
  const artifactsInline =
    artifacts.length > 0
      ? artifacts.map((a) => `[[artifacts/${a.name}|${a.name}]]`).join(", ")
      : "None";

  const turnBlocks = turns.map((turn) => {
    const parts = [`### Turn ${turn.index}`, "", `#### 👤 Prompt`, "", turn.prompt];
    if (turn.tools.length > 0) {
      parts.push("", `> [!abstract]- Actions taken (${turn.tools.length})`);
      for (const toolLine of turn.tools) {
        parts.push(`> - ${toolLine}`);
      }
    }
    if (includeThinking && turn.thinking.length > 0) {
      parts.push("", `> [!note]- Thinking`);
      for (const th of turn.thinking) {
        for (const l of th.split(/\r?\n/)) {
          parts.push(`> ${l}`);
        }
      }
    }
    if (turn.response) {
      parts.push("", `#### 🤖 Response`, "", turn.response);
    }
    return parts.join("\n");
  });

  const replacements = {
    "{{title}}": title.replace(/"/g, '\\"'),
    "{{conversation_id}}": conversationId,
    "{{date}}": date,
    "{{exported_at}}": exportedAt,
    "{{model}}": model,
    "{{turns}}": String(turns.length),
    "{{tool_calls}}": String(totalToolCalls),
    "{{canvas_filename}}": canvasFilename,
    "{{tags_yaml}}": tagsYaml,
    "{{artifacts_inline}}": artifactsInline,
    "{{turns_markdown}}": turnBlocks.join("\n\n---\n\n"),
  };

  let output = template;
  for (const [token, val] of Object.entries(replacements)) {
    output = output.split(token).join(val);
  }
  return output;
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
    "| Date | Conversation | Canvas | Model | Turns | Tags |",
    "| :--- | :--- | :--- | :--- | :---: | :--- |",
  ].join("\n");

  const tagStr = entry.tags.map((t) => `#${t}`).join(" ");
  const marker = `<!-- id:${entry.conversationId} -->`;
  const newRow = `| ${entry.date} | [[${entry.noteLink}\\|${entry.title}]] ${marker} | [[${entry.canvasLink}\\|Canvas]] | \`${entry.model}\` | ${entry.turns} | ${tagStr} |`;

  if (!fs.existsSync(indexPath)) {
    fs.mkdirSync(path.dirname(indexPath), { recursive: true });
    fs.writeFileSync(indexPath, `${header}\n${newRow}\n`, "utf8");
    return indexPath;
  }

  const existing = fs.readFileSync(indexPath, "utf8");
  const lines = existing.split(/\r?\n/);
  const existingIdx = lines.findIndex((l) => l.includes(marker));

  if (existingIdx !== -1) {
    lines[existingIdx] = newRow;
    fs.writeFileSync(indexPath, lines.join("\n").trimEnd() + "\n", "utf8");
  } else {
    fs.writeFileSync(indexPath, existing.trimEnd() + "\n" + newRow + "\n", "utf8");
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

  const rawTitle =
    title ||
    (parsed.turns[0]?.prompt || "Antigravity Conversation")
      .split(/\r?\n/)[0]
      .replace(/^\/\w+\s*/, "")
      .slice(0, 60);
  const safeTitle = sanitizeFilename(rawTitle, `Conversation ${conversationId.slice(0, 8)}`);
  const subfolder = exportSubfolder || cfg.exportSubfolder || "Antigravity/Conversations";
  const folderName = `${date} - ${safeTitle}`;
  const noteFilename = `${safeTitle}.md`;
  const canvasFilename = `${safeTitle}.canvas`;

  const tags = normalizeTags(cfg.defaultTags, extraTags);
  const rawArtifacts = discoverArtifacts(convDir);
  const artifacts = rawArtifacts.map((art) => ({
    ...art,
    vaultRelativePath: toPosixPath(path.join(subfolder, folderName, "artifacts", art.name)),
  }));

  const canvasData = buildCanvas({
    title: safeTitle,
    conversationId,
    date,
    model: parsed.model,
    turns: parsed.turns,
    totalToolCalls: parsed.totalToolCalls,
    artifacts,
    noteTitle: safeTitle,
    tags,
    maxCardChars: cfg.maxCardChars || 900,
  });

  const markdownContent = renderMarkdownNote({
    templatePath,
    title: safeTitle,
    conversationId,
    date,
    exportedAt,
    model: parsed.model,
    turns: parsed.turns,
    totalToolCalls: parsed.totalToolCalls,
    canvasFilename,
    artifacts,
    tags,
    includeThinking: Boolean(cfg.includeThinking),
  });

  const result = {
    conversationId,
    title: safeTitle,
    date,
    model: parsed.model,
    turns: parsed.turns.length,
    toolCalls: parsed.totalToolCalls,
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
      model: parsed.model,
      turns: parsed.turns.length,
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
  --title <title>              Custom title for the exported note & canvas
  --tags <tag1,tag2>           Comma-separated topic tags to add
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

  const conversationId = opts.conversationId || process.env.ANTIGRAVITY_CONVERSATION_ID || "";
  const extraTags = opts.tags ? opts.tags.split(",").map((s) => s.trim()).filter(Boolean) : [];

  const summary = exportConversation({
    conversationId,
    title: opts.title || "",
    extraTags,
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
