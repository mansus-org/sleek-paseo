---
id: 0002
title: Prototype screen (OpenDesign-style), backed by mocks/
author: felipe.vieira@deus.ai
status: draft
stage: intent
created: 2026-12-05
---

# Intent: prototype screen backed by `mocks/`

> Draft for brainstorming. Touch points verified in
> [foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md)
> §4.

## Problem

Shapers need to _show_, not just describe. Today the only way to express an idea in
Paseo is a text prompt to a coding agent. There is no surface where a non-technical
user can chat about an idea and watch a prototype take shape, and no place that
holds those prototypes as durable, shareable artifacts the rest of the team can
build from.

The SDLC playbook puts prototyping in the Plan/Design hand-off: the product owner
mocks the design from the accepted `intent.md`, iterates, and that mock becomes the
reference for the build.

## Proposed outcome

A prototype surface where a Shaper:

1. Chats with a planning agent about an intent (open-ended, OpenDesign-like).
2. Sees a live prototype rendered from generated files.
3. Iterates until it is good.
4. The prototype is saved under `mocks/` in the repository, so a Designer/Builder
   reads it directly from the branch — no export step, no separate tool.

The mock files are the artifact; they ride the same git history as the intent and
the eventual code.

## Affected users and systems

- **New plugin** (client + optional server) contributing a screen and a workspace/
  explorer panel (`packages/app/src/plugins/`, `docs/plugins.md`).
- **Rendering**: `html-frame/` (sandboxed `HtmlFrame`) or the built-in HTML file
  panel (`packages/app/src/file-panels/`) to show generated prototype HTML.
- **Persistence**: `fs.file.write.request` / `file.upload.request` into `mocks/` —
  no new daemon store.
- **Generation**: an ordinary Paseo agent (`create_agent_request`) with a Shaper-
  appropriate provider/model, whose job is to write/update files in `mocks/`.
- **Linkage**: a prototype references its originating intent
  (`intents/<id>`), so the board (intent 0003) can show "has prototype".

## Constraints

- **Build as a plugin first.** Keep the lean core intact (`docs/product.md`); a
  plugin is reversible and does not commit core to a specialized workflow.
- **Use the existing hardened HTML path** (`html-frame/html-preview-csp.ts`,
  native WebView guard) — do not introduce a new, unsandboxed renderer.
- **Cross-platform**: the surface must work on web, desktop, and mobile (plugin UI
  runs everywhere; color from theme tokens, size from `layout.compact`).
- **Mocks are plain files** — no proprietary format that only Paseo can read.
- **Forge-first, runs today.** Mocks are committed and PR'd like intents (same model
  as 0003) so teammates see them via `origin/main`. The plugin runs on today's
  single-owner daemon unchanged — it needs multi-user (0001) only for per-user
  attribution/roles, not to function. It is scheduled in M0 alongside the kanban
  plugin.

## Open questions

- What does a "prototype" generate — static HTML, a component sandbox, images, or a
  design-tool export? What does `mocks/<id>/` contain?
- Does the prototype agent run under the Shaper's own principal/budget (depends on
  intents 0001 and 0004)?
- One prototype per intent, or many variants per intent?
- Do we need live collaborative editing, or is single-author + git enough for v1?
- How much does this overlap with Claude Design / existing design tools we would
  rather connect to than rebuild?
  </content>
