---
type: antigravity-conversation
status: exported
title: "{{title}}"
conversation_id: "{{conversation_id}}"
created: {{date}}
exported_at: "{{exported_at}}"
model: "{{model}}"
turns: {{turns}}
tool_calls: {{tool_calls}}
canvas: "[[{{canvas_filename}}]]"
source: antigravity
tags:
{{tags_yaml}}
---

# {{title}}

> [!tip] Visual Flow
> Open the interactive turn-by-turn board: **[[{{canvas_filename}}]]**
> Browse all exports: **[[_Index|All Antigravity Conversations]]**

## Overview

| Property | Value |
| :--- | :--- |
| **Date** | `{{date}}` |
| **Conversation ID** | `{{conversation_id}}` |
| **Model** | `{{model}}` |
| **Turns** | {{turns}} |
| **Tool Calls** | {{tool_calls}} |
| **Artifacts** | {{artifacts_inline}} |

## Conversation Flow

{{turns_markdown}}
