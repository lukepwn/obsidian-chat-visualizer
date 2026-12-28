---
type: antigravity-conversation
status: exported
title: "{{title}}"
conversation_id: "{{conversation_id}}"
created: {{date}}
exported_at: "{{exported_at}}"
model: "{{model}}"
turns: {{turns}}
phases: {{phases_count}}
canvas: "[[{{canvas_filename}}]]"
source: antigravity
tags:
{{tags_yaml}}
---

# {{title}}

> [!summary] Summary
> {{summary}}
>
> **Visual Board:** [[{{canvas_filename}}]] · **All Exports:** [[_Index|Antigravity Index]]

| Date | Model | Turns | Phases | Artifacts |
| :--- | :--- | :---: | :---: | :--- |
| `{{date}}` | `{{model}}` | {{turns}} | {{phases_count}} | {{artifacts_inline}} |

{{decisions_section}}

## Journey (At a Glance)

{{phases_markdown}}

{{next_steps_section}}
{{transcript_section}}
