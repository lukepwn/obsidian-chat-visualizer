---
name: obsidian-conversation-canvas
description: >-
  Export an Antigravity conversation (current or past) into an Obsidian vault as
  a concise, at-a-glance Markdown summary note (with YAML properties/tags) and a
  compact Milestone/Phase Obsidian Canvas (.canvas) board. Use when the user
  asks to visualize a chat, summarize a conversation into Obsidian, create an
  Obsidian canvas from a conversation, or list/export past Antigravity chats.
---

# Obsidian Conversation Canvas Exporter (v2 — Concise Summary)

Export Antigravity conversations into an Obsidian vault as a **scannable, at-a-glance visual summary** (`.canvas`), a **concise executive Markdown note** (`.md`), and an auto-updated `_Index.md` dashboard—avoiding verbose word-for-word chat dumps.

## Prerequisites & First-Time Setup

1. Check if `config.json` exists in this skill directory and has a non-empty `vaultPath`.
2. If not configured, auto-detect local Obsidian vaults (including Obsidian Sync Remote Vaults' local synced folders):
   ```powershell
   node "<skill-dir>/scripts/export_conversation.mjs" --detect-vaults
   ```
3. Confirm the vault path with the user, then save it:
   ```powershell
   node "<skill-dir>/scripts/export_conversation.mjs" --set-vault "<chosen-vault-path>"
   ```

## Exporting a Conversation

### 1. Identify the conversation
- **Current conversation (default)**: Use `$ANTIGRAVITY_CONVERSATION_ID`.
- **Past conversation**: List recent local chats first and read the target `transcript.jsonl` to synthesize its summary:
  ```powershell
  node "<skill-dir>/scripts/export_conversation.mjs" --list 15
  ```

### 2. Synthesize a concise summary JSON (Required for best results)
Write a temporary JSON file (e.g. in your scratch directory) with the following schema:

```json
{
  "title": "Short descriptive title (3–6 words)",
  "summary": "1–2 sentence executive summary of the goal and final outcome.",
  "tags": ["topic/example", "topic/workflow"],
  "decisions": [
    "Key decision or takeaway (under 15 words)",
    "Another important trade-off or choice"
  ],
  "phases": [
    {
      "title": "1. Scope & Requirements",
      "turns": "Turns 1–2",
      "summary": "1-sentence summary of what happened in this milestone.",
      "highlights": [
        "Concise outcome or key action (no raw tool logs)",
        "Another meaningful bullet"
      ],
      "artifacts": ["implementation_plan.md"]
    }
  ],
  "nextSteps": [
    "Optional pending follow-up or action item"
  ]
}
```

**Conciseness Rules (strictly follow):**
- Collapse any conversation—even 30+ turns—into **3 to 6 logical Phases / Milestones**. Never create 1 card per raw turn on long chats.
- Keep `summary` to **1–2 sentences**.
- Keep each phase `summary` to **1 sentence** and `highlights` to **2–4 crisp bullets** (under ~15 words each).
- Do **not** copy raw prompts, verbatim assistant prose, or routine tool calls (`read_file`, status checks, retries). Focus on *what was decided, built, and verified*.
- Include 2–4 lowercase topic tags (`topic/<name>`).

### 3. Run the exporter
```powershell
node "<skill-dir>/scripts/export_conversation.mjs" `
  --conversation-id "<conversation-id>" `
  --summary-json "<path-to-summary.json>"
```

Optional flags:
- `--include-transcript`: Append the raw turn-by-turn log at the bottom of the Markdown note (off by default).
- `--vault "<path>"`: Override `vaultPath` from `config.json`.
- `--subfolder "<relative/path>"`: Override `exportSubfolder` (default `Antigravity/Conversations`).
- `--dry-run`: Validate and print JSON stats without writing files.

### 4. Verify & Report
Verify exit code `0` and share clickable links to the generated `.canvas`, `.md`, and `_Index.md` files.
