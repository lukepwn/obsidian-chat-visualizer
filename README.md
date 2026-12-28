# Obsidian Conversation Canvas (Antigravity Skill)

An on-demand [Antigravity](https://antigravity.google) skill that distills any Antigravity conversation (short or 50+ turns) into a **concise, at-a-glance Obsidian visual**—no word-for-word chat dumps:

1. **A compact native Obsidian Canvas board (`.canvas`)** using [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) (zero Obsidian plugins required):
   - **Executive Header Card**: Title, metadata, `#tags`, `[[Note]]` link, and 1–2 sentence **Summary**
   - **Key Decisions Card** (branching left): Crisp bulleted takeaways
   - **3–6 Milestone / Phase Cards** (vertical spine): 1-sentence summary + 2–4 short bullets per phase
   - **Artifact Link Cards** (branching right): Compact cards with clickable links to `.md`/image artifacts created during the chat
   - **Next Steps Card** (bottom): Optional checklist of open follow-ups
2. **A concise Markdown summary note (`.md`)** with Obsidian YAML Properties, nested tags, Summary, Key Decisions, Phase Breakdown, and Next Steps.
3. **A central `_Index.md` dashboard** inside `Antigravity/Conversations/` tracking every export with its Summary, Note link, Canvas link, and tags.

```mermaid
flowchart TD
    H["🧭 Executive Summary<br/>Title · Metadata · #tags · Summary"]
    D["💡 Key Decisions (Left)"]
    P1["1. Requirements & Scope"]
    P2["2. Architecture & Plan"]
    P3["3. Build & Verification"]
    ART["📄 Artifact File Node (Right)"]
    N["➡️ Next Steps (Bottom)"]

    H -.-> D
    H --> P1 --> P2 --> P3 --> N
    P2 -.->|artifact| ART
```

## Requirements

- **Node.js 20+** (zero npm dependencies)
- **Obsidian** (works with local vaults and Obsidian Sync Remote Vaults via their local synced folder)

## Installation

Clone this repository into your global Antigravity skills directory:

**Windows (PowerShell):**
```powershell
git clone https://github.com/lukepwn/obsidian-chat-visualizer.git "$env:USERPROFILE\.gemini\config\skills\obsidian-conversation-canvas"
```

**macOS / Linux:**
```bash
git clone https://github.com/lukepwn/obsidian-chat-visualizer.git ~/.gemini/config/skills/obsidian-conversation-canvas
```

### Configure your Obsidian vault

Auto-detect your local Obsidian vault(s):
```powershell
node "$env:USERPROFILE\.gemini\config\skills\obsidian-conversation-canvas\scripts\export_conversation.mjs" --detect-vaults
```

Save your chosen vault path into `config.json` (git-ignored):
```powershell
node "$env:USERPROFILE\.gemini\config\skills\obsidian-conversation-canvas\scripts\export_conversation.mjs" --set-vault "C:\Path\To\Your\ObsidianVault"
```

## Usage

Inside any Antigravity chat, just ask:
- *"Visualize this chat in Obsidian"*
- *"Summarize and export this conversation to Obsidian"*
- *"List my recent Antigravity chats and export one to Obsidian"*

Or run the CLI directly:
```powershell
# List recent local conversations
node scripts/export_conversation.mjs --list 15

# Export using an AI-synthesized summary JSON (recommended)
node scripts/export_conversation.mjs --conversation-id "<id>" --summary-json summary.json

# Export standalone (auto-condensed fallback, no summary JSON required)
node scripts/export_conversation.mjs --conversation-id "<id>" --title "My Chat" --tags "topic/obsidian"

# Optionally append the raw transcript inside collapsed callouts
node scripts/export_conversation.mjs --conversation-id "<id>" --summary-json summary.json --include-transcript
```

## Customization

- **Note Properties & Template**: Edit `resources/note_template.md`.
- **Defaults & Tags**: Edit `config.json` (`exportSubfolder`, `maxCardChars`, `includeTranscript`, `updateIndex`, `defaultTags`).

## Running Tests

```powershell
node --test scripts/test_export.mjs
```
