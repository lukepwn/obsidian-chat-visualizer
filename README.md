# Obsidian Conversation Canvas (Antigravity Skill)

An on-demand [Antigravity](https://antigravity.google) skill that exports local Antigravity conversations (`transcript.jsonl` + artifacts) into an **Obsidian** vault as:

1. **A structured Markdown note (`.md`)** with Obsidian YAML Properties, nested tags, collapsible tool-call callouts, and the full untruncated turn log.
2. **A native Obsidian Canvas board (`.canvas`)** using the open [JSON Canvas 1.0](https://jsoncanvas.org/spec/1.0/) spec — zero Obsidian plugins required!
   - Vertical top-to-bottom turn-by-turn flow (`Prompt → Grouped Actions → Assistant Response`)
   - Color-coded cards wrapped in per-turn groups
   - Conversation artifacts embedded as native file nodes branching to the right
3. **A central `_Index.md` tracker** inside `Antigravity/Conversations/` that automatically logs every exported conversation with links to both its Note and Canvas.

```mermaid
flowchart TD
    H["Header Card<br/>Title · Metadata · #tags · [[Note]]"] --> P1["Turn 1: User Prompt (Cyan)"]
    P1 -->|actions| A1["Grouped Actions (Yellow)"]
    A1 -->|response| R1["Assistant Response (Green)"]
    R1 -->|artifact| ART["implementation_plan.md (Purple File Node)"]
    R1 --> P2["Turn 2: User Prompt (Cyan)"]
```

## Requirements

- **Node.js 20+** (zero npm dependencies)
- **Obsidian** (works with both local vaults and Obsidian Sync Remote Vaults via their local synced folder)

## Installation

Clone this repository into your global Antigravity skills directory:

**Windows (PowerShell):**
```powershell
git clone <your-repo-url> "$env:USERPROFILE\.gemini\config\skills\obsidian-conversation-canvas"
```

**macOS / Linux:**
```bash
git clone <your-repo-url> ~/.gemini/config/skills/obsidian-conversation-canvas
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
- *"Export this conversation to Obsidian"*
- *"List my recent Antigravity chats and export one to Obsidian"*

Or run the CLI directly:
```powershell
# List recent local conversations
node scripts/export_conversation.mjs --list 15

# Export a specific conversation
node scripts/export_conversation.mjs --conversation-id "<id>" --title "My Chat" --tags "topic/obsidian,topic/design"

# Dry run (no files written)
node scripts/export_conversation.mjs --conversation-id "<id>" --dry-run
```

## Customization

- **Note Properties & Template**: Edit `resources/note_template.md` to customize YAML frontmatter fields, headings, or callout styles.
- **Exporter Settings**: Edit `config.json` (`exportSubfolder`, `maxCardChars`, `includeThinking`, `updateIndex`, `defaultTags`).

## Running Tests

```powershell
node --test scripts/test_export.mjs
```
