---
name: obsidian-conversation-canvas
description: >-
  Export an Antigravity conversation (current or past) into an Obsidian vault as
  a Markdown summary note with YAML properties/tags and a vertical turn-by-turn
  Obsidian Canvas (.canvas) board showing prompts, grouped tool actions,
  assistant responses, and artifacts. Use when the user asks to visualize a
  chat, export a conversation to Obsidian, create an Obsidian canvas from a
  conversation, or list/export past Antigravity chats.
---

# Obsidian Conversation Canvas Exporter

Export local Antigravity conversation transcripts (`transcript.jsonl`) and artifacts into an Obsidian vault as linked Markdown notes (`.md`), native Obsidian Canvas boards (`.canvas`), and a central `_Index.md` tracker.

## Prerequisites & First-Time Setup

1. Check if `config.json` exists in this skill directory (`C:\Users\lukep\.gemini\config\skills\obsidian-conversation-canvas\config.json` on Windows, or `~/.gemini/config/skills/obsidian-conversation-canvas/config.json` on macOS/Linux) and has a non-empty `vaultPath`.
2. If `vaultPath` is not configured yet, run vault auto-detection:
   ```powershell
   node "<skill-dir>/scripts/export_conversation.mjs" --detect-vaults
   ```
3. Confirm the vault path with the user (note: Obsidian Sync "Remote Vaults" always have a local synced folder on disk), then save it:
   ```powershell
   node "<skill-dir>/scripts/export_conversation.mjs" --set-vault "<chosen-vault-path>"
   ```

## Exporting a Conversation

### 1. Choose the conversation
- **Current conversation (default)**: Use `$ANTIGRAVITY_CONVERSATION_ID` (or pass `--conversation-id "<id>"`).
- **Past conversation**: List recent local conversations first so the user can choose:
  ```powershell
  node "<skill-dir>/scripts/export_conversation.mjs" --list 15
  ```

### 2. Pick a concise title and 2–4 topic tags
Before running the exporter, synthesize:
- A clean human-readable `--title` (e.g. `"Obsidian Conversation Visualizer Planning"`).
- 2–4 concise lowercase topic tags via `--tags` (e.g. `"topic/obsidian,topic/planning,topic/skills"`).

### 3. Run the exporter
```powershell
node "<skill-dir>/scripts/export_conversation.mjs" `
  --conversation-id "<conversation-id>" `
  --title "<Title>" `
  --tags "topic/example,topic/workflow"
```

Optional flags:
- `--vault "<path>"`: Override the vault path from `config.json`.
- `--subfolder "<relative/path>"`: Override the export subfolder (default `Antigravity/Conversations`).
- `--dry-run`: Parse and print JSON stats without writing any files.

### 4. Verify & Report
The script prints a JSON summary containing `notePath`, `canvasPath`, `indexPath`, `artifactPaths`, `turns`, `toolCalls`, `nodeCount`, and `edgeCount`.
- Verify the command exited with code `0` and all output files exist.
- Share clickable file links to the generated `.md` note, `.canvas` file, and `_Index.md` tracker.

## Customization

- **Note layout & YAML properties**: Edit [note_template.md](./resources/note_template.md).
- **Defaults & tags**: Edit `config.json` (copied from [config.example.json](./config.example.json)).
