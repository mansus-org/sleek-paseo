---
id: 0001
title: Multi-user, role-based Paseo (Shapers / Designers / Builders)
author: felipe.vieira@deus.ai
status: draft
stage: intent
created: 2026-12-05
---

# Intent: multi-user, role-based Paseo

> Draft for brainstorming. Nothing here is a plan yet. See
> [foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md)
> §3 for the verified touch points this intent depends on.

## Problem

Paseo today is a **single-owner** tool: every direct session authenticates as one
principal, `owner`, holding every permission
(`packages/server/src/server/session-admission-auth.ts`). That is right for one
developer driving their own agents. It does not fit a team where different people
do fundamentally different jobs:

- **Shapers** (PO, BA, stakeholders) plan and design. They do not write code and
  should not see or touch arbitrary code.
- **Designers** (tech leads, UI/UX) turn intents into designs, review PRs, and
  move work forward.
- **Builders** (engineers, devops, QA) do the building — and Paseo's current
  workflow already serves them well.

There is no per-user identity, no role, and no way to scope what a non-technical
user can reach. Roles are also _deliberately_ not persisted today
(`authorization/index.ts`), so this is a direction change, not a bug fix.

## Proposed outcome

A Paseo daemon can serve several humans at once, each as a distinct principal with
a role that expands to a permission preset:

- **Shaper** → read the repo + write only `intents/` and `mocks/`; drive planning
  agents; cannot touch code.
- **Designer** → Shaper authority + write `designs/` and code, open/review PRs.
- **Builder** → the current full workspace authority (today's default experience).

Work is attributed to the user who did it. Admins (holders of `daemon.manage` /
`access.manage`) manage principals, credentials, and role assignments.

This aligns with the AI-native SDLC playbook: humans stay accountable for judgment
calls, and the chain of commits is the audit trail of who asked for what.

**Deployment (decided 2026-12-05):** Paseo runs as a team web service on Kubernetes;
everyone uses the Paseo web client in the browser and logs in at the start. No Hub.
The target is **daemon-per-user pods (topology B)** — the A "one shared daemon"
stopgap is skipped. This is the key simplification: each pod runs an ordinary
**single-user** daemon, so pod/namespace boundaries provide isolation and the daemon
does **not** need a multi-principal admission rewrite or enforced workspace-scoped
grants. The multi-user work is mostly k8s platform work (gateway, per-role pod
templates, forge-backed shared state), not daemon internals. See
[foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md)
§8.

**Sequencing:** this intent is scheduled **after** the kanban (0003) and prototype
(0002) plugins, which run on today's single-owner daemon unchanged. Build those
first; layer multi-user on once they prove the file/forge-backed model.

## Affected users and systems

- **Daemon admission**: `session-admission-auth.ts` must mint a real
  `principalId`/permission set from a credential store instead of the hardcoded
  `owner`.
- **New principal/credential store** under `$PASEO_HOME` (JSON + Zod + atomic),
  seeded by pairing (`pairing-offer.ts`, `pairing-qr.ts`).
- **Authorization**: the reserved workspace-scoped grant
  (`Grant.resource: { kind: "workspace"; ids }`, `docs/permissions.md`) must be
  **enforced** across every resource-bearing RPC and outbound observation — the
  largest new enforcement surface. File preview must gain resource enforcement
  first (`SECURITY.md#local-daemon-trust-boundary`).
- **Attribution**: author principal on agent/workspace records
  (`agent-storage.ts`, `workspace-registry.ts`), via `labels`/`metadata` first.
- **App**: a **login screen** before the web client connects, an identity/role
  surface (`hosts/`, `devices/`), role presets client-side, and role-aware
  navigation (Shapers land on the board, not the code).
- **Deployment**: k8s web service; the daemon already serves the web UI (`web-ui.ts`)
  and accepts many clients. Under daemon-per-user pods (target B), a gateway mints a
  pod + credential per login.

## Constraints

- **Roles are presets, not stored authority.** Keep roles as client-side
  expansions to the 9 semantic permissions, mirroring how owner/operator/viewer
  already work. Do not add a daemon-side role table — it fights the existing
  design (`docs/permissions.md`).
- **Protocol stays backward-compatible** (`docs/protocol-compatibility.md`): new
  fields optional, gate the feature on `server_info.features.*`, tag every shim
  `COMPAT(...)`.
- **Keep the single-owner experience intact** for solo users — no password, local
  credential, land as owner.
- **The trust boundary is the whole problem.** Paseo assumes one trusted local user:
  `workspace.write` grants a terminal (a shell on the pod), and file preview reads any
  daemon-readable file (`SECURITY.md#local-daemon-trust-boundary`). On one shared
  daemon (v1 A), roles cannot be a security boundary — a technical user bypasses them
  via the API or a terminal. Real isolation (Shapers genuinely cannot reach code)
  needs either enforced workspace-scoped grants + file-preview scoping, or
  daemon-per-user pods (B). Be explicit which guarantee each milestone makes.

## v1 scope cut (M1)

The smallest multi-user slice, given B-target and no stopgap:

**In**

- Gateway auth (SSO/OIDC) → routes a login to that user's daemon pod.
- Per-user daemon **pod** (k8s), running an ordinary single-user Paseo daemon.
- Three **role-based pod templates**: Shaper (view of `intents/`+`mocks/`, no code,
  no terminal), Designer (+ `designs/` + code + PRs), Builder (full Paseo as today).
- **Attribution via git authorship** — each pod commits as its user; the board reads
  "who" from commit history. Minimal daemon change.
- Forge (`origin/main`) as shared board/intents state.

**Out (deliberately deferred)**

- Multi-principal admission inside one daemon (pods make it unnecessary).
- Enforced workspace-scoped grants (pod boundaries replace them for v1).
- Per-user budgets (intent 0004, M2).
- Live pre-merge collaboration.

**Risk to prove first:** can a Shaper pod expose only `intents/`+`mocks/` without the
rest of the repo (sparse checkout / mediated FS)? If not, Shaper isolation leaks and
M1 is not safe to ship. De-risk this before building the gateway.

## Open questions

- Gateway: build on an existing ingress + OIDC proxy, or a bespoke service? How does
  it authenticate the WebSocket upgrade and route it to the right pod?
- Does the pod's daemon run unprotected-within-pod (trust the network boundary) or
  hold a gateway-minted credential identifying the principal?
- Shaper repo access mechanism: sparse checkout, a read-only mediated FS, or a
  separate intents-only repo synced to main?
- Pod lifecycle: one long-lived pod per user, or ephemeral per-session pods? Cost and
  worktree-cleanup implications at team scale.
- Attribution when an **agent** commits on the user's behalf — co-author trailer, or
  the user as author and the agent in the message?
  </content>
