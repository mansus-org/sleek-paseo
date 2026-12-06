---
id: 0003
title: File-based kanban board (intents/ as cards)
author: felipe.vieira@deus.ai
status: build
stage: build
ticket: tkt_17673f
design: ../designs/0003-file-based-kanban.design.md
created: 2026-12-05
updated: 2026-12-05
---

# Intent: file-based kanban board

> **Stage: build** — design accepted after a full grilling pass (2026-12-05) and the
> ticket advanced to build. Design artifact:
> [designs/0003-file-based-kanban.design.md](../designs/0003-file-based-kanban.design.md).
> These transitions (`intent → design → build`, front-matter + a `Paseo-Stage` commit
> trailer) are exactly the moves the board will perform; done by hand to dogfood the
> lifecycle we are building.

> Draft for brainstorming. Touch points verified in
> [foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md)
> §5.

## Problem

The team needs a shared place to see work move from idea to design to build. A
normal kanban tool (Jira, Linear) lives outside the repo, so the board and the code
drift apart and the board becomes a second source of truth to reconcile.

The SDLC playbook keeps the repo authoritative: every stage commits an artifact the
next stage reads, and the commit chain is the audit trail. A board should be a
**view over those artifacts**, not a separate database.

## Proposed outcome

A kanban board inside Paseo where:

- Each **card** is an `intents/<id>.intent.md` file.
- Each **column** is the card's `status`/`stage` front-matter
  (intent → design → build → …).
- **Moving a card** edits the front-matter and/or commits the next artifact — e.g.
  moving intent → design creates `designs/<id>` (the Designer's new design file).
- The board reads a **shared board ref** (default `origin/main`), not the current
  branch — so everyone sees the same backlog regardless of what branch or machine
  they are on. There is no kanban store to keep in sync; the ref is the state.
- A card can spawn a Paseo agent seeded with the intent as context.

### The critical constraint: shared visibility needs a shared ref

A board that read `intents/` from the current checkout would be invisible to
teammates: the files sit on a feature branch, and (more fundamentally) Paseo is
per-user-daemon, so a ticket in one daemon's working tree does not exist for
another. **The board must read a ref every daemon fetches — `origin/main` or a
dedicated board branch on the forge — not any local branch.**

Creating or moving a card is therefore a git workflow Paseo runs **for** the user:
branch off main → write/update `intents/<id>.md` → commit → push → PR. Low-ceremony
creation PRs auto-merge so the backlog fills; the intent→design acceptance is the
gated human-reviewed PR. "Tickets on main before a sprint" = batch-merging the
sprint's intents to the board ref so every board shows them. Full flow and
primitives in
[foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md)
§5.

**Build forge-first from day one.** The target deployment is daemon-per-user pods
(intent 0001, topology B), where the forge is the shared truth and each pod reads
`origin/main`. Build the plugin against that model now — read tickets from
`origin/main`, create/move them via branch → commit → push → PR — even though it is
first developed on today's single-owner daemon. That path works today (the single
daemon just fetches `origin/main`) and needs no rework when per-user pods land. Do
**not** build against a "read the local `main` checkout" shortcut.

Shapers live on this board (planning + their intents); Designers work the board
plus code + PRs.

## Affected users and systems

- **Board UI**: a plugin **sidebar-view replacement** (`docs/plugins.md` "Replace
  sidebar content") or a plugin screen (`client.addScreen`).
- **Read/watch**: `file_explorer_request`, `fs.file.subscribe.request` on
  `intents/` and `designs/`; the recursive watcher (`server/file-observer/`)
  already streams changes.
- **Read from a ref**: `git ls-tree origin/<board-ref> -- intents/` + `git show`
  via `runGitCommand` (`utils/run-git-command.ts`) — no extra checkout, no reading
  the working tree. Refresh on fetch (the project git observer watches root `.git`).
- **Create/move a card**: Paseo-automated branch → `fs.file.write.request` →
  `checkout_commit_request` → `checkout_push_request` → `checkout_pr_create_request`,
  with `checkout.forge.set_auto_merge.request` for low-ceremony creation PRs.
- **Advance status on merge**: `server/auto-archive-on-merge/` and
  `agent/change-request-watches/` already watch PRs and act on merge.
- **Agent per card**: `create_agent_request` seeded with the intent file.
- **Tags/swimlanes**: reuse the existing **workspace labels** catalog
  (`server/workspace-labels/`, `WORKSPACE_LABEL_COLORS`) instead of a new tag
  system.
- **Permissions**: Shaper writes `intents/`+`mocks/`; Designer writes `designs/`+
  code — enforced by intent 0001's workspace-scoped grants.

## Constraints

- **Repo is the source of truth.** The board renders files; it never holds state
  the files don't.
- **No new persistence framework** — front-matter in Markdown + git history.
- **Plugin first** (`docs/product.md`), reversible, before any core proposal.
- **Watcher limits**: respect the file-observation ownership/teardown rules
  (`docs/file-observation.md`); don't add a second recursive watch.

## Open questions

- **Board ref:** `origin/main`, or a dedicated long-lived board branch (e.g.
  `paseo/board`) that isolates ticket churn from code history at the cost of a
  parallel branch? (Topology resolved to B / forge-as-truth — see intent 0001.)
- **Fetch cadence:** poll, fetch-on-focus, or a forge webhook? The board is only as
  fresh as the pod's last fetch of the board ref.
- **Plugin git/forge access:** the plugin's server contribution runs git + the forge
  API itself (plugin server code has Node/process access); confirm it can mint PRs
  with the pod's forge token rather than needing new daemon RPCs.
- **Live planning:** two Shapers drafting in one session is not solved by
  files-on-a-ref. Is "small fast PRs" enough for v1, or do we need a live channel?
- Card schema: what front-matter fields define a card (status, author, stage,
  links to `mocks/`/`designs/`, assignee principal)?
- Ordering within a column — a field, or filename ordering?
- How do cards relate to Paseo **workspaces/agents** — does opening a card open or
  create a workspace?
  </content>
