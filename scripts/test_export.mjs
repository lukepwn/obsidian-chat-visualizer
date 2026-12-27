import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

import {
  extractUserRequest,
  parseTranscript,
  buildCanvas,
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
  assert.equal(parsed.totalToolCalls, 2); // update_focus ignored
  assert.equal(parsed.turns[0].prompt, "Build a canvas exporter");
  assert.equal(parsed.turns[0].response, "Here is your implementation plan.");
  assert.deepEqual(parsed.turns[0].writtenFiles, ["plan.md"]);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test("buildCanvas produces valid non-overlapping JSON Canvas 1.0 layout", () => {
  const canvas = buildCanvas({
    title: "Test Chat",
    conversationId: "conv-123",
    date: "2026-12-27",
    model: "gemini-4-neon-medium",
    totalToolCalls: 2,
    noteTitle: "Test Chat",
    tags: ["antigravity", "topic/test"],
    turns: [
      {
        index: 1,
        prompt: "First question",
        tools: ["`read_file` a.md", "`edit_file` b.md"],
        response: "First answer",
        writtenFiles: ["plan.md"],
      },
      {
        index: 2,
        prompt: "Second question",
        tools: [],
        response: "Second answer",
        writtenFiles: [],
      },
    ],
    artifacts: [{ name: "plan.md", vaultRelativePath: "Antigravity/Conversations/2026-12-27 - Test Chat/artifacts/plan.md" }],
  });

  const ids = new Set(canvas.nodes.map((n) => n.id));
  assert.equal(ids.size, canvas.nodes.length, "All node IDs must be unique");

  for (const edge of canvas.edges) {
    assert.ok(ids.has(edge.fromNode), `Edge fromNode exists: ${edge.fromNode}`);
    assert.ok(ids.has(edge.toNode), `Edge toNode exists: ${edge.toNode}`);
  }

  // Verify spine text cards do not overlap vertically
  const spineCards = canvas.nodes
    .filter((n) => n.type === "text")
    .sort((a, b) => a.y - b.y);
  for (let i = 1; i < spineCards.length; i++) {
    const prevBottom = spineCards[i - 1].y + spineCards[i - 1].height;
    assert.ok(
      spineCards[i].y >= prevBottom,
      `Card ${spineCards[i].id} (y=${spineCards[i].y}) overlaps ${spineCards[i - 1].id} (bottom=${prevBottom})`
    );
  }

  // Verify artifact file node exists
  const artNode = canvas.nodes.find((n) => n.type === "file");
  assert.ok(artNode, "Artifact file node should be created");
  assert.equal(artNode.color, "6");
});

test("exportConversation writes note, canvas, artifacts, and upserts _Index.md", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "agy-obs-e2e-"));
  const brainDir = path.join(tmpRoot, "brain");
  const vaultDir = path.join(tmpRoot, "vault");
  const convId = "test-conv-001";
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
        content: "<USER_REQUEST>\nTest export flow\n</USER_REQUEST>",
      }),
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        model: "gemini-4-neon-medium",
        tool_calls: [{ name: "write_file", args: { Path: '"plan.md"' } }],
        content: "Exported successfully!",
      }),
    ].join("\n"),
    "utf8"
  );
  fs.writeFileSync(path.join(brainDir, convId, "plan.md"), "# Plan\nDetails", "utf8");

  const res1 = exportConversation({
    conversationId: convId,
    title: "Demo Export",
    extraTags: ["topic/demo"],
    vaultPath: vaultDir,
    brainDir,
  });

  assert.ok(fs.existsSync(res1.notePath));
  assert.ok(fs.existsSync(res1.canvasPath));
  assert.ok(fs.existsSync(res1.indexPath));
  assert.equal(res1.artifactPaths.length, 1);

  const noteText = fs.readFileSync(res1.notePath, "utf8");
  assert.match(noteText, /type: antigravity-conversation/);
  assert.match(noteText, /- topic\/demo/);
  assert.match(noteText, /\[\[Demo Export\.canvas\]\]/);

  // Re-exporting should upsert _Index.md instead of duplicating the row
  exportConversation({
    conversationId: convId,
    title: "Demo Export",
    extraTags: ["topic/demo"],
    vaultPath: vaultDir,
    brainDir,
  });
  const indexLines = fs
    .readFileSync(res1.indexPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l.includes(`<!-- id:${convId} -->`));
  assert.equal(indexLines.length, 1, "_Index.md should upsert instead of duplicating");

  fs.rmSync(tmpRoot, { recursive: true, force: true });
});
