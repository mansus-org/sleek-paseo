# Integration map: multi-user, roles, prototyping, kanban, model proxy

Where to touch Paseo to add a role-based, multi-user SDLC workflow. Grounded in
the AI-native SDLC playbook (Anthropic, Aug 2026) and in verified Paseo code.

Read first: [auth.md](auth.md) §0 (the single-owner fact),
[architecture.md](architecture.md), [frontend.md](frontend.md) §9 (plugin host).

## 1. The playbook mapping

The playbook turns the linear SDLC into a loop where **each stage commits an
artifact the next stage reads**:

```
idea/ticket/alert → intent.md → (PO accepts) → spec/design → (plan) → build → PR → merge → prod → breach → intent.md
```

Your three roles land on three stages:

| Role                             | Playbook stage                           | Primary artifact        | Lives in             |
| -------------------------------- | ---------------------------------------- | ----------------------- | -------------------- |
| **Shaper** (PO, BA, stakeholder) | Plan + Design (originator/product owner) | `intent.md`, prototypes | `intents/`, `mocks/` |
| **Designer** (tech lead, UI/UX)  | Design (tech lead/architect)             | `design` file, PRs      | `designs/`           |
| **Builder** (eng, devops, QA)    | Build                                    | code, tests, PRs        | the repo             |

Key playbook principles that shape the design:

- Non-engineers don't need git; a connector commits files for them.
- The artifact set (`intent.md` + `design` + code) travels through PRs; **the chain
  of commits is the audit trail**.
- Nothing is implemented without an accepted plan; a human always makes the
  accept-into-build call.
- Builders' flow is the stage that is already good — the playbook's "Build" stage
  _is_ plan-mode + auto-mode + worktrees, which is what Paseo already does.

So **Builders need almost no new product** — they use Paseo as-is. The new surfaces
are for Shapers and Designers, plus the cross-cutting multi-user and model-proxy
infrastructure.

## 2. The folders are repo state, not daemon state

`intents/`, `mocks/`, `designs/` are **ordinary directories in the user's
repository**, not Paseo stores. That is the playbook's model (the repo is the
source of truth) and it fits Paseo cleanly:

- Paseo already watches the working tree and serves file reads/writes
  (`fs.file.*`, `file.upload.request`, `file_explorer_request`).
- A worktree already carries these folders, so a Shaper's board and a Builder's
  branch share one history.
- No schema migration, no new persistence framework — the content is files.

This means the Shaper board (feature 3) and the prototype store (feature 2) are
**views over `intents/` and `mocks/`**, and a card's "move to design" is a commit
that adds a file under `designs/`. The whole workflow can be built without a new
daemon database.

## 3. Feature 1 — multi-user and roles

### What exists

- A real **permission model**: 9 semantic permissions, per-RPC enforcement
  (`packages/protocol/src/daemon-permissions.ts`,
  `packages/server/src/server/authorization/operation-permissions.ts`).
- **Principals + credentials + pairing** as concepts
  (`docs/permissions.md`, `pairing-offer.ts`).
- **Owner/operator/viewer UI presets** that expand to permissions but are
  explicitly **not persisted as roles** (`authorization/index.ts`).
- The **Hub** maps many external users/roles onto one service principal, treating
  their identity as opaque (`server/hub/`).

### What's missing (the gap)

- **Direct sessions always admit as the single `owner` with all permissions**
  (`session-admission-auth.ts`; [auth.md](auth.md) §0). There is no per-user
  identity on a direct connection.
- **No role concept is persisted anywhere** — by deliberate design.
- **No per-user attribution** on agents/workspaces beyond free-form `labels`.

### Where to touch

| Need                                                   | Touch point                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mint a distinct principal per human (not just `owner`) | `session-admission-auth.ts` → return `principalId`/permissions from a credential store instead of the hardcoded `owner`. This is the load-bearing change.                                                                                                                                                                                                 |
| Store principals + credentials                         | New store under `$PASEO_HOME` (JSON, Zod, atomic) following the `data-model.md` store rules; seeded by pairing (`pairing-offer.ts`).                                                                                                                                                                                                                      |
| Map a role → permission preset                         | Keep roles **client-side presets** that expand to permissions (mirror `OWNER_PERMISSIONS`). A "Shaper" role = `workspace.read` + a narrow write scope; "Designer" = `workspace.write`/`workspace.manage`; "Builder" = the current full workspace set. Do **not** persist the role string as authority (respect `docs/permissions.md`).                    |
| Scope a Shaper to intents/mocks, not arbitrary code    | Needs the reserved **workspace-scoped grant** (`Grant.resource: { kind: "workspace"; ids }`) to be enforced — today it is declared but not wired. Enforcement must cover every resource-bearing RPC and outbound observation, and file preview must gain resource enforcement first (`docs/permissions.md`). This is the biggest new enforcement surface. |
| Attribute work to a user                               | Add the authoring principal to agent/workspace records (`agent-storage.ts`, `workspace-registry.ts`) via `labels`/`metadata` first (cheap, no schema break), later a first-class field.                                                                                                                                                                   |
| Show "who" in the app                                  | `hosts/`, `devices/`, and a new identity surface; the daemon already exposes `daemon.clients.list.request` (`access.manage`).                                                                                                                                                                                                                             |

**Recommendation:** treat roles as **permission presets over a real
per-principal admission path**, exactly as the daemon already treats
owner/operator/viewer — and lean on the Hub model for externally-triggered,
opaque-identity cases. Avoid inventing a daemon-side role table; it fights the
existing design.

## 4. Feature 2 — prototype screen (OpenDesign-style), backed by `mocks/`

A Shaper chats + prototypes; the output is files under `mocks/`.

### Build it as a plugin first

The plugin client host (`packages/app/src/plugins/`, `docs/plugins.md`) can
contribute:

- A **screen** (`client.addScreen`) and a **sidebar item** for the prototyping
  surface.
- A **workspace/explorer panel** scoped to the workspace, reading/writing `mocks/`.
- **HtmlFrame** (`packages/app/src/html-frame`) to render generated prototype HTML
  in a sandboxed frame — this is the existing, hardened way to show live HTML.
- A **composer item** / its own chat that drives a Paseo agent whose job is to
  generate/update mock files (ordinary `create_agent` + prompts).

### Touch points

| Need                           | Touch point                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| Render prototypes              | `html-frame/` (sandboxed), or the built-in HTML file panel (`file-panels/`).               |
| Persist mocks                  | `fs.file.write.request` / `file.upload.request` into `mocks/` (no new store).              |
| Drive generation with an agent | `create_agent_request` with a Shaper-appropriate provider/model; the agent edits `mocks/`. |
| Export to build                | the mock file _is_ the reference; a Designer/Builder reads it from the repo.               |

Building it as a plugin keeps the lean core intact (`docs/product.md`) and is
reversible. If it proves core-worthy, promote it later.

## 5. Feature 3 — file-based kanban, backed by `intents/`

A board whose columns are stages and whose cards are `intents/*.md` files; moving a
card writes/annotates files (e.g. intent → design emits a `designs/<id>` file).

### Model

- A card = one `intents/<id>.intent.md` with front-matter (`status`, `author`,
  stage). Column = the `status` field. Moving a card = editing front-matter and/or
  committing a new artifact under `designs/`.
- The board is a **view over the filesystem**, reconciled by the existing file
  watcher — no kanban database.

### Touch points

| Need                      | Touch point                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Board UI                  | Plugin **sidebar-view replacement** (`client` sidebar view slot, `docs/plugins.md` "Replace sidebar content") or a plugin screen.               |
| Read/watch cards          | `file_explorer_request`, `fs.file.subscribe.request` on `intents/`; the recursive watcher already streams changes (`file-observer/`).           |
| Move a card               | `fs.file.write.request` to update front-matter; create `designs/<id>` on the intent→design transition.                                          |
| Attach an agent to a card | `create_agent` seeded with the intent file as context; the agent produces the spec/design.                                                      |
| Permissions               | Shaper role: write to `intents/` + `mocks/`; Designer role: write to `designs/` + code. Enforced by the workspace-scoped grants from feature 1. |

The existing **workspace labels** catalog (`workspace-labels/`,
`WORKSPACE_LABEL_COLORS`) is a ready-made, colored, host-local tag system — reuse it
for board swimlanes/tags instead of inventing one.

### The visibility problem: the board must read a shared ref, not a branch

A board that reads `intents/` from the current checkout is invisible to others for
two reasons: the files sit on a feature branch, and — more fundamentally — Paseo is
**per-user-daemon and local-first**, so a ticket in your daemon's working tree does
not exist for a teammate's daemon on another machine. "Shared" therefore cannot mean
"a local branch." It must mean **a ref both daemons fetch: `origin/main` (or a
dedicated board branch on the forge).**

Design rule: **the board is a project-level, ref-pinned view over a configured board
ref (default `origin/main`), decoupled from any workspace's branch.** It must not
read the working tree of whatever worktree a user happens to be in.

Reading tickets from a ref without a checkout is feasible with primitives the daemon
already has — it reads git beyond the working tree today (`checkout.commits.list`,
`checkout.commits.file_diff`) and runs arbitrary git via `runGitCommand`
(`utils/run-git-command.ts`). The new capability:
`git ls-tree origin/<board-ref> -- intents/` + `git show origin/<board-ref>:<file>`,
refreshed on fetch (the project git observer already watches the root `.git`).

### Intent creation as a git workflow

Creating/moving a ticket is a git operation Paseo performs **for** the user (the
playbook's "non-engineers use a connector"). Paseo already owns every primitive:

| Step                        | Primitive                                                                          |
| --------------------------- | ---------------------------------------------------------------------------------- |
| Branch off main             | `worktree-core.ts` (branch-off), `checkout_switch_branch_request`                  |
| Write the intent file       | `fs.file.write.request` into `intents/<id>.md`                                     |
| Commit + push               | `checkout_commit_request`, `checkout_push_request`                                 |
| Open a PR                   | `checkout_pr_create_request`                                                       |
| Auto-merge low-ceremony PRs | `checkout.forge.set_auto_merge.request`                                            |
| Advance status on merge     | `server/auto-archive-on-merge/`, `agent/change-request-watches/` (merge-triggered) |

**Two merge policies**, matched to the decision's weight:

- **Create a ticket** → low-ceremony PR against the board ref, **auto-merged**, so the
  backlog fills fast and appears on everyone's board (after fetch) as `status: draft`.
- **intent → design acceptance** (the PO's "build this") → the gated human call: a
  reviewed PR whose merge emits `designs/<id>` and triggers build. "A human team mate
  always makes this call" (playbook).

**"Tickets on main before a sprint"** is exactly this: sprint planning batch-merges
the planned intents to the board ref, so every daemon's board shows the backlog. The
board filters by `status`/milestone; a sprint is a set of intents in a ready state.

Actual design/build work still branches off main per ticket as a normal worktree
(Paseo's existing flow). That branch's `designs/<id>` and code land via its own PR;
on merge, automation bumps the ticket's status on the board ref.

## 6. Feature 4 — admin-only model proxy with per-user budgets

An embedded LiteLLM-style proxy: admins configure which models Paseo may reach;
every user gets a budget.

### What exists to build on

- **Provider/model config** lives in `config.json` under `agents.providers`
  (custom providers via `extends`, per-provider command/env/model config,
  `paseoTools` policy) — `docs/data-model.md`, `docs/custom-providers.md`.
- **Usage sources** already exist as a plugin capability: `registerUsageSource`,
  `UsageReport`, the Usage modal and per-agent usage cards
  (`packages/plugin/src/server/usage.ts`, `packages/app/src/usage/`). This is the
  budget/metering surface.
- Providers resolve their executable/launch through the daemon
  (`provider-registry.ts`, `connect({ launch })`), and the daemon can inject
  `env` and rewrite `command` per provider — the hook a proxy needs.
- Permissions already separate `daemon.manage` (config/providers) from
  `workspace.write` (running agents) — "admin configures models" = `daemon.manage`.

### Where to touch

| Need                                       | Touch point                                                                                                                                                                                                                                                                                                                |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Run a proxy the daemon points providers at | A **built-in plugin** or a daemon service that exposes an OpenAI-compatible endpoint; point custom providers' `agents.providers.<id>.command`/`env` (base URL, key) at it. Custom-provider config is exactly this shape (`docs/custom-providers.md`).                                                                      |
| Admin-only model configuration             | Gate the config RPCs on `daemon.manage` (already the requirement for `set_daemon_config_request`, `plugin.*`). Admin = a principal with `daemon.manage`; non-admins lack it.                                                                                                                                               |
| Per-user budget                            | Needs **per-principal identity** (feature 1) so usage attributes to a user. Model the budget as a usage source (`registerUsageSource`) keyed by principal; enforce by rejecting a run when the principal's budget is spent — a new check in the agent run path (`agent/create-agent/`, `agent-prompt.ts`) or at the proxy. |
| Surface budgets                            | The existing Usage modal and agent usage cards (`packages/app/src/usage/`) already render per-account windows/balances — extend to per-user.                                                                                                                                                                               |
| Route model choice                         | The composer's `agent-controls`/`provider-selection` already pick provider+model from the catalog; the proxy constrains the catalog (admins decide which models appear).                                                                                                                                                   |

**Dependency:** feature 4's "per-user budget" is blocked on feature 1's
per-principal admission. Without distinct principals there is no "user" to budget.
The proxy itself (admin-configured model allow-list + OpenAI-compatible endpoint)
can ship independently as a plugin/service.

## 7. Sequencing (decided 2026-12-05)

Plugins first, multi-user platform after — the plugins run on today's single-owner
daemon unchanged, so they deliver value without waiting on the k8s work.

1. **M0 — kanban plugin (0003) + prototype plugin (0002)**, built **forge-first**
   (read/write tickets and mocks via `origin/main` + PR). Useful now for one dev or a
   small trusted team.
2. **M1 — multi-user platform (0001, topology B)**: gateway (login + routing),
   per-role pod templates, git-authorship attribution, forge-backed board. Small
   daemon surface; mostly k8s infra.
3. **M2 — model proxy + per-user budgets (0004)**: standalone k8s service; budgets
   once M1 provides per-user pods/tokens.

Build the plugins as **plugins**, not core — the product doc's bar is that core
additions must earn their place, and plugins are the sanctioned extension path
(`docs/product.md`, `docs/plugins.md`). Build them **forge-first** from day one
(not against a single-daemon "read local main" shortcut) so they are already correct
for B and need no rework when per-user pods land.

## 8. Deployment model (decided 2026-12-05)

Paseo runs as a **team web service**: deployed on Kubernetes, used through the Paseo
web client in the browser, with **login at the start of a session**. No Hub. This is
Paseo's self-host path (the daemon serves the web UI via `web-ui.ts` and accepts
many clients), not the default desktop/local-first model.

### The trust-boundary catch

Paseo's security model assumes **a single trusted local user**
(`SECURITY.md#local-daemon-trust-boundary`): every authenticated session today is
the `owner` principal with full authority, `workspace.write` grants a terminal (a
shell on the host), and file preview accepts any daemon-readable file outside daemon
state. So **putting a whole team on one daemon process gives every user a shell on
the pod and read access to everyone's code, secrets, and the model-proxy keys.**
Roles on one shared daemon are UI affordances, not a security boundary — anyone
technical bypasses them via the API or a terminal.

Two ways to run the service, with a real security line between them:

|                     | A. One shared daemon                                        | B. Daemon-per-user pods                                     |
| ------------------- | ----------------------------------------------------------- | ----------------------------------------------------------- |
| Isolation           | none (trusted team only)                                    | real (k8s pod/namespace per user)                           |
| Roles               | UI affordances (hide code from Shapers)                     | enforced (Shapers cannot reach code)                        |
| Board visibility    | reads the daemon's local `main` checkout, live              | forge is shared truth — each pod reads `origin/<board-ref>` |
| Push/PR for intents | process/audit only (visibility is free)                     | also the visibility mechanism                               |
| Infra               | one deployment                                              | gateway + login mints a pod + credential per user           |
| Fit today           | matches multi-client daemon; blocked only on per-user login | matches per-daemon design; needs orchestration              |

**Decision (2026-12-05): B is the target; A is skipped.** Each user gets their own
daemon pod, so pod/namespace boundaries provide isolation and each pod runs an
ordinary **single-user** daemon. The consequence is the important one: the daemon
needs **no** multi-principal admission rewrite and **no** enforced workspace-scoped
grants — those were the "grueling" parts, and B removes them. The multi-user work
becomes k8s platform work: a gateway (login + routing to pods), per-role pod
templates, and the forge as shared state. Tracked in intent 0001.

### Resolved question answers

- **Topology:** shared web service on k8s. Start as one daemon (A).
- **Shapers connect as:** direct principals authenticated at login. Hub dropped.
- **Board ref:** `origin/main`, read from the daemon's own checkout — one history,
  no fetch latency on a shared daemon. A board worktree pinned to main gives the
  file-watcher live board updates on merge. Push/PR for intents is now process/audit,
  not the visibility mechanism.
- **Fetch cadence:** moot on one shared daemon (local checkout; it pulls/merges
  locally). Relevant again only under B (per-pod fetch of `origin/main`).
- **Live pre-merge collaboration:** possible without git — all web clients share one
  daemon's WebSocket fan-out, so a draft intent can be a daemon synced collection
  (like the queue/timeline, `packages/app/src/sync/`) with only committed state going
  to git. Not required for v1; the door is open.
- **Model proxy:** its own **k8s service/pod**, not in-daemon. Paseo providers point
  at it via `agents.providers.<id>.env` (base URL + per-user token); budgets enforced
  at the proxy keyed by that token. In-daemon only for a single-box build.

### Still open

- Gateway design: existing ingress + OIDC proxy vs. bespoke; how it authenticates the
  WebSocket upgrade and routes to a pod.
- Shaper repo-access mechanism: sparse checkout, read-only mediated FS, or an
  intents-only repo synced to main. (The one isolation risk to de-risk before M1.)
- Pod lifecycle: long-lived per user vs. ephemeral per session; worktree cleanup at
  team scale.

Resolved: topology = **B**; the **A stopgap and shared `daemon.auth.password` are
skipped** — go straight to per-user pods + gateway auth and per-principal credentials.
</content>
