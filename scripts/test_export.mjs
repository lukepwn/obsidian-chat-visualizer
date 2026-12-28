import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  extractUserRequest,
  parseTranscript,
  buildSummaryCanvas,
  exportConversation,
} from "./export_conversation.mjs";

test("extractUserRequest strips metadata wrappers and preserves artifact comments", () => {
  const raw = `<USER_REQUEST>\nHello Antigravity\n</USER_REQUEST>\n<ADDITIONAL_METADATA>ignored</ADDITIONAL_METADATA>`;
  assert.equal(extractUserRequest(raw), "Hello Antigravity");

  const approval = `Comments on artifact URI: file:///plan.md\n\nThe user has approved this document.\n\n<USER_REQUEST>\n</USER_REQUEST>`;
  assert.equal(extractUserRequest(approval), "Approved artifact.");
});

test("parseTranscript groups multi-step tool calls per turn and ignores update_focus", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "agy-obs-parse-"));
  const transcriptPath = path.join(tmpDir, "transcript.jsonl");
  const lines = [
    {
      step_index: 0,
      type: "USER_INPUT",
      created_at: "2026-12-27T22:00:00Z",
      content: "<USER_REQUEST>\nBuild a canvas exporter\n</USER_REQUEST>",
    },
    {
      step_index: 1,
      type: "PLANNER_RESPONSE",
      model: "gemini-4-neon-medium",
      tool_calls: [
        { name: "update_focus", args: { focus: '"Working"' } },
        { name: "read_file", args: { Path: '"C:\\\\demo\\\\SKILL.md"' } },
        { name: "write_file", args: { Path: '"C:\\\\demo\\\\plan.md"' } },
      ],
    },
    {
      step_index: 2,
      type: "PLANNER_RESPONSE",
      model: "gemini-4-neon-medium",
      content: "Here is your implementation plan.",
    },
  ];
  fs.writeFileSync(transcriptPath, lines.map((l) => JSON.stringify(l)).join("\n"), "utf8");

  const parsed = parseTranscript(transcriptPath);
  assert.equal(parsed.turns.length, 1);
  assert.equal(parsed.model, "gemini-4-neon-medium");
  assert.equal(parsed.totalToolCalls, 2);
  assert.equal(parsed.turns[0].prompt, "Build a canvas exporter");
  assert.deepEqual(parsed.turns[0].writtenFiles, ["plan.md"]);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("buildSummaryCanvas creates compact non-overlapping milestone layout with left decisions and right artifacts", () => {
  const canvas = buildSummaryCanvas({
    title: "Concise Test",
    tldr: "Built a compact milestone visualizer for Obsidian.",
    date: "2026-12-27",
    model: "gemini-4-neon-medium",
    turnCount: 14,
    noteTitle: "Concise Test",
    tags: ["antigravity", "topic/obsidian"],
    decisions: ["Use native JSON Canvas", "Summarize into 3–6 phases"],
    phases: [
      {
        title: "1. Discovery",
        turns: "Turns 1–4",
        summary: "Scoped requirements and picked native Canvas.",
        highlights: ["Zero community plugins", "Auto-detect local vault"],
        artifacts: [],
      },
      {
        title: "2. Implementation",
        turns: "Turns 5–14",
        summary: "Built and verified the Node.js exporter.",
        highlights: ["All unit tests passing", "Pushed to GitHub"],
        artifacts: ["plan.md"],
      },
    ],
    nextSteps: ["Export a longer real-world chat"],
    artifacts: [
      {
        name: "plan.md",
        vaultRelativePath: "Antigravity/Conversations/2026-12-27 - Concise Test/artifacts/plan.md",
      },
    ],
  });

  const ids = new Set(canvas.nodes.map((n) => n.id));
  assert.equal(ids.size, canvas.nodes.length, "All node IDs must be unique");

  for (const edge of canvas.edges) {
    assert.ok(ids.has(edge.fromNode), `Edge fromNode exists: ${edge.fromNode}`);
    assert.ok(ids.has(edge.toNode), `Edge toNode exists: ${edge.toNode}`);
  }

  // Spine cards (x === 0) must have >= 100px vertical spacing so arrow labels stay visible
  const spineCards = canvas.nodes
    .filter((n) => n.type === "text" && n.x === 0)
    .sort((a, b) => a.y - b.y);
  assert.equal(spineCards.length, 4); // header + 2 phases + nextSteps
  for (let i = 1; i < spineCards.length; i++) {
    const prevBottom = spineCards[i - 1].y + spineCards[i - 1].height;
    assert.ok(spineCards[i].y - prevBottom >= 100, `Spine card ${spineCards[i].id} needs >=100px gap`);
  }

  // Left decisions card & right compact artifact link card exist with generous horizontal gap
  const decNode = canvas.nodes.find((n) => n.id === "node-decisions");
  assert.ok(decNode && decNode.x + decNode.width <= -140, "Decisions card should branch left with >=140px gap");
  const artNode = canvas.nodes.find((n) => n.id.startsWith("artifacts-"));
  assert.ok(artNode && artNode.type === "text" && artNode.x >= 700, "Compact artifact link card should branch right");
  assert.match(artNode.text, /\[\[.*plan\.md\|plan\.md\]\]/);
});

test("exportConversation writes concise note without verbatim transcript by default, and includes it when requested", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-obs-v2-e2e-"));
  const brainDir = path.join(tmpRoot, "brain");
  const vaultDir = path.join(tmpRoot, "vault");
  const convId = "test-conv-v2";
  const logsDir = path.join(brainDir, convId, ".system_generated", "logs");
  fs.mkdirSync(logsDir, { recursive: true });
  fs.mkdirSync(vaultDir, { recursive: true });

  fs.writeFileSync(
    path.join(logsDir, "transcript.jsonl"),
    [
      JSON.stringify({
        step_index: 0,
        type: "USER_INPUT",
        created_at: "2026-12-27T22:10:00Z",
        content: "<USER_REQUEST>\nVERY_LONG_VERBATIM_PROMPT_TOKEN\n</USER_REQUEST>",
      }),
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        model: "gemini-4-neon-medium",
        content: "VERY_LONG_VERBATIM_RESPONSE_TOKEN",
      }),
    ].join("\n"),
    "utf8"
  );

  const summaryData = {
    title: "Concise Demo",
    summary: "Quick 1-sentence executive overview.",
    tags: ["topic/demo"],
    decisions: ["Keep notes concise"],
    phases: [
      {
        title: "1. Setup",
        turns: "Turn 1",
        summary: "Configured the demo.",
        highlights: ["Verified concise output"],
        artifacts: [],
      },
    ],
    nextSteps: ["Ship v2"],
  };

  const res = exportConversation({
    conversationId: convId,
    summaryData,
    vaultPath: vaultDir,
    brainDir,
  });

  const conciseNote = fs.readFileSync(res.notePath, "utf8");
  assert.match(conciseNote, /> \[!summary\] Summary/);
  assert.match(conciseNote, /Quick 1-sentence executive overview\./);
  assert.match(conciseNote, /## Key Decisions/);
  assert.match(conciseNote, /## Journey \(At a Glance\)/);
  assert.match(conciseNote, /- \[ \] Ship v2/);
  assert.doesNotMatch(conciseNote, /VERY_LONG_VERBATIM_PROMPT_TOKEN/);

  // Re-export with includeTranscript: true
  const resFull = exportConversation({
    conversationId: convId,
    summaryData,
    includeTranscript: true,
    vaultPath: vaultDir,
    brainDir,
  });
  const fullNote = fs.readFileSync(resFull.notePath, "utf8");
  assert.match(fullNote, /## Raw Transcript/);
  assert.match(fullNote, /VERY_LONG_VERBATIM_PROMPT_TOKEN/);

  // _Index.md upserted once with TL;DR
  const indexText = fs.readFileSync(resFull.indexPath, "utf8");
  const rows = indexText.split(/\r?\n/).filter((l) => l.includes(`<!-- id:${convId} -->`));
  assert.equal(rows.length, 1);
  assert.match(rows[0], /Quick 1-sentence executive overview\./);

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
