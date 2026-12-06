---
id: 0003
title: Branch-as-lifecycle kanban board / code factory
author: felipe.vieira@deus.ai
status: draft
stage: design
intent: ../intents/0003-file-based-kanban.intent.md
created: 2026-12-05
updated: 2026-12-05
grilled: 2026-12-05
---

# Design: branch-as-lifecycle kanban board / code factory

Design artifact for [intent 0003](../intents/0003-file-based-kanban.intent.md),
produced through a full grilling pass (decisions log in §18). Written methodically so
the method — and the skills it defines — carry forward to the autonomous code
factory. Verified against
[foundation/docs/architecture.md](../foundation/docs/architecture.md),
[foundation/docs/worktree-lifecycle.md](../foundation/docs/worktree-lifecycle.md),
and [foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md).

## 1. North star

The board is the **control plane and audit trail of a code factory**. A ticket is a
branch; opening it spins a worktree and an orchestrator agent; stages advance as
artifacts land and status changes; deploy is a merge. The exact model a human drives
by hand is the one an automated loop drives at scale.

## 2. Principles

1. **Reuse Paseo first.** Agents, subagents, worktrees, merges,
   `auto-archive-on-merge`, and `change-request-watches` already exist — use them.
   Build nothing Paseo already does.
2. **Skill-driven, then config-driven, then (last) code.** The SDLC _method_ lives in
   versioned repo **skills** the agents follow; the pipeline _shape_ lives in
   **config** (`factory/factory.json`); hard-coded plugin code is the thin shell of
   last resort.
3. **The board is read-only.** It reflects git state. The only writes it offers are
   the create-intent on-ramp and the manual publish gate — both human-gated.
4. **Git is the interface.** Stage changes are commits; visibility is a push; the
   commit chain is the audit trail.

## 3. Core model: ticket = branch

One ticket is one git branch. The branch _is_ the ticket, the workspace, and the
agent's context. The pipeline _is_ the set of ticket branches; `main` is shipped-only.

- Visibility is **on push**, not on merge — a published ticket branch is seen by
  everyone who fetches.
- The board reads **refs**, never one checkout's working tree, so in-flight work
  across all branches is visible.

## 4. Conventions

| Thing             | Convention                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Ticket branch     | `ticket/<id>-<slug>`; `<id>` is opaque `tkt_<hex>` (no shared counter → no concurrent-create race), `<slug>` from the title |
| Sub-worker branch | `ticket/<id>/<worker-slug>`, branched off the ticket branch                                                                 |
| Intent file       | `intents/<id>.intent.md` on the ticket branch                                                                               |
| Design file       | `designs/<id>.design.md` on the ticket branch (added at Design)                                                             |
| Mocks             | `mocks/<id>/…` on the ticket branch (prototype plugin, intent 0002)                                                         |
| Status            | `status:` in the intent front-matter on the branch tip — **authoritative, machine-readable**                                |
| Audit mirror      | `Paseo-Stage: <stage>` commit trailer on each transition commit                                                             |
| Pipeline config   | `factory/factory.json` — stages, branch prefix, template paths, stale threshold, provider/profile per stage                 |
| Methodology       | versioned skills in the repo (create-intent, design, build-orchestrate, integrate, transition)                              |

Intent and design files **merge into `main`** with the ticket, so `main` keeps a
permanent record of every shipped intent + design.

## 5. Stages

`intent → design → build → test → deploy → done` (the list is config, not hard-coded).

| Stage  | Meaning                       | Derived from                                              |
| ------ | ----------------------------- | --------------------------------------------------------- |
| intent | Shaper shaping                | branch exists, `status: intent`                           |
| design | Designer producing the design | `designs/<id>.design.md` present **or** `status: design`  |
| build  | Orchestrator/Builder coding   | `status: build`                                           |
| test   | Ready for / under test        | `status: test`                                            |
| deploy | PR open, merging to `main`    | `status: deploy` and/or an open change request            |
| done   | Shipped                       | PR **merged** to `main`; branch archived (no live branch) |

Derive from **artifact presence** only where unambiguous (a design file ⇒ ≥ Design);
otherwise the **front-matter `status` wins**. Presence is a sanity check, never an
override.

## 6. Status: source of truth

Authoritative = `status:` front-matter on the branch tip (one value, machine-readable,
parsed by board + automation + factory). Each transition commit also carries a
`Paseo-Stage` trailer **derived from** the front-matter, for an append-only audit log.
If they disagree, front-matter wins and the board flags drift. Rejected:
status-in-branch-name (renames lose history, break pinned worktrees/PRs) and
status-from-free-text (not machine-readable).

## 7. The board (read-only)

- **Read path:** `git ls-remote --heads origin 'refs/heads/ticket/*'` → every ticket
  branch + tip SHA (one cheap call); for each branch whose tip SHA **changed since
  last read**, `git show <sha>:intents/<id>.intent.md` and parse front-matter;
  unchanged branches reuse the cached stage. The **Done** column reads the forge's
  **merged change requests** (no live branch).
- **Scale:** the per-tip-SHA cache bounds fan-out; all board git runs in the daemon's
  **background git lane** (never starves the normal lane — see worktree-lifecycle §9).
- **Refresh:** fetch on board focus + a periodic interval; forge webhook deferred
  (needs ingress under topology B).
- **Shows:** per card — stage, title, assignee/owner, a **stale** badge (no commits
  for a config N days), and an advisory **drift** flag for illegal transitions.
- **Writes:** none, except the create-intent on-ramp and the publish gate (§8).

## 8. Create-intent on-ramp and the manual publish gate

The one non-technical entry point. A Paseo agent seeded with the **`create-intent`
skill** interviews the human analyst-style and drafts `intents/<id>.intent.md` from
the repo template `factory/templates/intent.md` (built-in default as fallback).

**Manual publish gate.** The draft is **not** committed/pushed automatically. A human
reviews it in the UI and presses an explicit **Publish / Create ticket** gate; only
then does the plugin branch off `main`, commit the intent (`status: intent`), and
**push** — which is the moment the ticket becomes visible on everyone's board. The
same gate governs **mocks** (prototype plugin, 0002): the agent edits `mocks/<id>/…`,
and a human presses publish before they are committed + pushed to the ticket branch.
Nothing non-technical reaches the shared forge without a human pressing the gate.
(Downstream technical commits by orchestrators/agents on ticket branches follow
normal git, not this gate.)

**Create ≠ open.** Creating a ticket only makes the branch + intent (it appears in
Intent). Opening it for work (§9) is a separate, technical step.

**Q-R experiment:** whether a skill-seeded chat alone carries non-technical users, or
whether they need a more guided flow, is an **M0 try-and-measure**, not a settled
design point. Start with the chat + gate; add hand-holding if users struggle.

## 9. Opening a ticket: the orchestrator

Opening a ticket creates a worktree **checked out on the ticket branch**
(`workspace.create.request`, `source.kind: worktree`, action `checkout`,
branch `ticket/<id>` — Paseo's `checkout-branch` intent) and launches a
**stage-aware orchestrator agent** seeded with the ticket's intent + design and its
current stage. The orchestrator is the factory's unit of execution; the same launch
mechanism serves every stage (the Design stage's orchestrator produces
`designs/<id>.design.md`).

## 10. Parallel sub-workers and integration (reuse Paseo)

Parallel work on one ticket is expected. Git locks a branch to one worktree, so each
sub-worker is a **Paseo subagent** in its own worktree on a sub-branch
`ticket/<id>/<worker>`. The **orchestrator** integrates their output back into the
ticket branch using **Paseo's existing** agent/subagent/worktree/merge — there is
**no custom integration lane to build**; Paseo already coordinates fleets well.
Conflicts the orchestrator can't resolve are surfaced to a human and the ticket holds
its stage. Integrated sub-workers are torn down (subagent archive/cascade).

## 11. Stage transitions

A transition is a **convention**, not a new tool: write the front-matter `status` +
`Paseo-Stage` trailer, commit, push — performed by agents with their normal git/shell
tools, guided by the **`transition` skill**. Authority: **only the orchestrator or a
human** sets the ticket's stage; sub-workers work their sub-branch and never touch
ticket stage. Enforcement is **advisory in v1** — the board flags illegal jumps as
drift; hard forge-side enforcement (branch protection + required status check) is
deferred until the topology-B ingress/CI exists.

## 12. Deploy and done

Deploy opens a change request from `ticket/<id>` to `main`
(`checkout_pr_create_request`; optional auto-merge via
`checkout.forge.set_auto_merge.request`). On merge, Paseo's `auto-archive-on-merge`
and `change-request-watches` archive the branch and tear down its workspace. The
**Done column reads the forge's merged change requests** — the branch is gone.

## 13. Serialization and identity

- **Cross-pod serialization** of writes to one branch is the **remote ref** itself:
  atomic compare-and-swap push (`--force-with-lease`/expected-old-oid); the loser
  refetches and retries. The pod provides local ordering. Under topology B a ticket is
  worked in its **owner's pod**, so concurrent cross-pod writes to one ticket are rare.
- **Identity/ownership:** a ticket records an **assignee/owner** in the intent
  front-matter and via **git authorship** (the pod commits as its user). The board
  shows ownership. Full role enforcement arrives with intent 0001.

## 14. Skills and config (the thin shell)

- **Skills** (versioned in the repo, referenced by config): `create-intent`,
  `design`, `build-orchestrate`, `integrate`, `transition`. These carry the method and
  are exactly what the autonomous factory later runs unattended.
- **Config** (`factory/factory.json`): the stage list, `ticket/` branch prefix,
  template paths, stale threshold, and the provider/profile per stage. The pipeline is
  reshaped by editing config, not code.
- **Templates**: `factory/templates/intent.md` (and later design/others), org-owned.

## 15. Plugin architecture (thin)

One plugin, client + server (`docs/plugins.md`):

| Contribution                  | Does                                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Server RPC `tickets.list`     | `ls-remote` + per-SHA-cached `git show` of intent front-matter; merged-PR list for Done. Subscribable.            |
| Server RPC `tickets.publish`  | the manual gate's action: branch (for create) + commit + push of intents/mocks with CAS.                          |
| Client: read-only board       | columns from `tickets.list`; stage/assignee/stale/drift display; "Open" → worktree + orchestrator via `PaseoApi`. |
| Client: create-intent on-ramp | launches the `create-intent`-skill agent chat; renders the **Publish gate**.                                      |

Everything else — opening, orchestration, sub-workers, integration, transitions,
deploy — is **agents following skills on existing Paseo**, not plugin code. Confirm
the plugin server can push/PR with the pod's forge token rather than needing new
daemon RPCs.

## 16. The factory loop (post-v1)

v1 is **human-triggered**: a person opens a ticket. The autonomous loop — scan for
tickets in a ready stage, open them, let the orchestrator run the stage, advance the
status, open the PR, let merge archive it — is a **later** milestone that reuses the
identical skills and mechanisms. The board is its control plane; branch history is its
audit trail.

## 17. Areas of concern

- **Git fan-out at scale** — mitigated (ls-remote + per-SHA cache + background lane),
  but measure with hundreds of ticket branches.
- **Branch hygiene** — stale ticket branches accumulate; the stale badge surfaces
  them but only merge (or explicit action) removes a ticket.
- **Shaper isolation** — opening a ticket worktree exposes the repo; under topology B a
  Shaper's pod needs a scoped checkout (intent 0001's M1 risk).
- **Status drift** — front-matter is sole authority; trailer/presence are advisory;
  the board flags disagreement.
- **Done asymmetry** — Done reads forge PRs, live columns read branches.
- **Create-flow UX for non-technical users** — unproven; Q-R experiment.

## 18. Decisions log (grilled 2026-12-05)

| #                      | Decision                                                                                  |
| ---------------------- | ----------------------------------------------------------------------------------------- |
| Done source            | Forge **merged-PR list**                                                                  |
| Transition concurrency | **Remote ref CAS** is the true lock; pod gives local ordering                             |
| Ticket id              | Opaque `tkt_<hex>` + slug; no shared counter                                              |
| Intent/design on main  | **Merge into `main`** (shipped record)                                                    |
| Board scope            | **One board per repo**, reads that repo's origin                                          |
| Legal transitions      | Explicit graph (forward + send-back); illegal = flagged drift                             |
| Parallel per ticket    | **Yes** — sub-workers as subagents on sub-branches, orchestrator integrates (reuse Paseo) |
| Board writes           | **Read-only** except create-intent + publish gate                                         |
| Transition mechanism   | Git commits via a **skill**, not a new tool                                               |
| Enforcement            | **Advisory** in v1 (drift flag); forge-side hard enforcement deferred                     |
| Create surface         | Skill-seeded agent chat; **create ≠ open**                                                |
| Orchestrator           | Opening a ticket starts a **stage-aware orchestrator** owning the fleet                   |
| Stage authority        | **Orchestrator/human only**; sub-workers never set stage                                  |
| Ownership              | Assignee in front-matter + git authorship                                                 |
| Integration            | Orchestrator does it via **existing Paseo**; no custom lane                               |
| Manual gate            | Intents **and** mocks commit/push only behind a human **publish gate** in the UI          |
| Shell                  | Reuse-first → skill-driven → config-driven → minimal code                                 |

## 19. Open / deferred

- Create-flow hand-holding depth (Q-R) — M0 experiment.
- Models/budgets per stage — intents **0001** (roles) and **0004** (proxy).
- Forge-side hard enforcement of transitions — after topology-B ingress/CI.
- Multi-repo boards — out of scope for v1.

## 20. M0 build slices

Thin vertical slices, forge-first, reuse-first, on today's single-owner daemon:

1. **Read-only board** — `tickets.list` (ls-remote + `git show`, cache later) → board
   screen with columns. Proves the branch-as-lifecycle read model.
2. **Create-intent + publish gate** — skill-seeded agent chat drafts the intent; the
   human gate does branch + commit + push; the ticket appears in Intent. (Measure the
   Q-R hand-holding question here.)
3. **Open a ticket** — worktree on the branch + a stage-aware orchestrator agent.
4. **Parallel sub-workers + integration** — reuse Paseo subagents/worktrees; the
   orchestrator integrates. (Little to no new code; mostly the skills.)
5. **Perf + Done** — per-SHA cache + background lane; wire Done to merged PRs and
   `auto-archive-on-merge`.
   </content>
