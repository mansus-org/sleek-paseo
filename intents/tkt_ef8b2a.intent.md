---
id: tkt_ef8b2a
title: HTML prototypes on intents (a plugin next to the kanban board)
author: felipe.vieira@deus.ai
status: intent
stage: intent
ticket: tkt_ef8b2a
created: 2026-12-16
---

# Intent: HTML prototypes on intents

## Problem

Shapers write an intent in words, but they can't see the feature they are describing.
A written intent is hard to picture, so the idea gets misread and only gets corrected
at the design or build stage.

To get visual feedback, Shapers change the real app code directly. That design-quality
code then gets merged into the product. They have no safe place to try out how the
feature should look and behave, so they work in the app itself.

## Proposed outcome

A new Paseo plugin that extends the intent surface from the kanban board. An intent
can then carry **high-fidelity HTML prototypes**, in the spirit of Open Design.

- **Generate.** From the intent, a Shaper asks an agent to produce an HTML prototype of
  the feature.
- **Preview live.** The Shaper opens and clicks through the prototype inside Paseo,
  from the intent/card.
- **Iterate.** The Shaper asks for changes in plain language ("make the button bigger",
  "add an empty state"), and can keep several versions or variants side by side.
- **Looks like the target product.** The prototype looks like the app the Shaper is
  building, not like Paseo. It is a high-fidelity wireframe, delivered as plain HTML
  files.
- **One form factor per prototype.** The Shaper picks phone or desktop for each
  prototype.
- **Lives with the intent.** Prototype files are stored inside the intent's folder in
  the repo, so they travel with the ticket like every other artifact on the board.
- **Feeds the design stage.** The intent and its prototype are two faces of the same
  coin. When the card moves intent → design, the chosen prototype goes to the
  Designer (person or agent) as the reference to build from.

The prototype is the Shaper's sandbox. Shapers change the prototype and never touch
app code.

### Success looks like

- Shapers can see their changes visually, interactively, and iteratively, without
  touching app code.
- Shapers stop merging code into the real app code.

## Affected users and systems

- **Shapers.** They create and iterate on prototypes while drafting an intent.
- **Reviewers and Designers.** They open the prototype from the card to react before
  design, and use it as the reference during design.
- **Paseo plugin system.** This is a new plugin next to the kanban plugin
  ([docs/plugins.md](../docs/plugins.md)).
- **Kanban board / intent surface.** This is where prototypes are opened and previewed.
- **`intents/` in the repo.** Prototype files are stored here, next to the intent.
- **The factory pipeline** (`factory/skills/create-intent`, `design`). Prototype
  creation joins the intent stage, and the design stage reads the prototype.

## Constraints

- The kanban board keeps working as it does today.
- The Publish flow stays the same. The person still reviews and presses Publish, which
  does the branch, commit, and push.
- Prototypes can never touch app code. They are standalone HTML that is kept apart
  from the product source.
- Prototypes are plain HTML files that open on their own.

## Out of scope

- Comments or annotations on prototypes.
- Sharing prototypes outside Paseo.
- Exporting to Figma or other design tools.
- Running prototypes against real data or real backends.

## Open questions

- **Folder layout.** Today an intent is a single file (`intents/<id>.intent.md`).
  Either each intent becomes a folder (e.g. `intents/<id>/intent.md` plus
  `prototypes/`), or a folder sits next to the file. The design stage decides, and has
  to keep the existing board and the existing intents working.
- **Matching the target product's look.** How does the agent learn what "the app being
  built" looks like? Options include reading that repo's styles and components,
  screenshots, or a style brief in the intent.
- **Versions and variants.** How are they named and stored, and how does the Shaper
  mark one as "the chosen one" that goes to design?
- **Previewing safely.** Prototypes are generated HTML/JS shown inside Paseo, so they
  need to run isolated from the app and the daemon. Does preview have to work on the
  phone app as well as desktop and web?
- **Board presence.** Should a card show that it has a prototype, e.g. with a badge or
  thumbnail?
- **Relationship to Open Design.** Is Open Design only inspiration, or should the
  plugin reuse or integrate any of it?
