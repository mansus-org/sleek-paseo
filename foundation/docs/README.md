# Paseo foundation docs

A self-contained report on how Paseo works today and where a multi-user,
role-based SDLC workflow (Shapers / Designers / Builders) would plug in.

Written against the repo at `/workspace/sleek-paseo` (package version `0.19.1`).
Every claim here was verified against source; file references point at the exact
module. This folder is a **report**, separate from the repo's own `docs/`, which
owns the maintained system documentation. Where this report and `docs/` disagree,
`docs/` and the code win.

| Doc                                                    | What's in it                                                                                                    |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| [architecture.md](architecture.md)                     | Full system architecture: packages, daemon, protocol, data flow, storage, deployment                            |
| [auth.md](auth.md)                                     | Authentication and authorization: admission, principals, the permission table, pairing, relay E2EE, Hub         |
| [worktree-lifecycle.md](worktree-lifecycle.md)         | Git worktree integration: workspace model, creation modes, placement, archive/removal, recovery                 |
| [backend.md](backend.md)                               | The daemon (`packages/server`) end to end: module map, sessions, agent manager, persistence, providers, plugins |
| [frontend.md](frontend.md)                             | The client app (`packages/app` + `packages/client`): routing, state/replica, surfaces, platform gating          |
| [multi-user-integration.md](multi-user-integration.md) | Where to touch to add Shapers / Designers / Builders, mapped to the AI-native SDLC playbook                     |

The companion intent for the feature itself lives at
[`intents/0001-multi-user-roles.intent.md`](../../intents/0001-multi-user-roles.intent.md).

## The one-paragraph model

Paseo is a **local-first client/server system**. A **daemon** (`packages/server`,
Node.js) runs on your machine, spawns and manages **agent** processes (Claude Code,
Codex, Copilot, OpenCode, Pi, OMP, ACP), and streams their output over a single
**WebSocket** protocol (`packages/protocol`). **Clients** — the Expo app
(`packages/app`), the CLI (`packages/cli`), and the Electron desktop
(`packages/desktop`) — connect through a client library (`packages/client`) to
observe and drive agents. Work happens in **workspaces** (a `cwd` inside a
**project**), optionally isolated as git **worktrees**. Remote access is optional,
through an end-to-end-encrypted **relay** (`packages/relay`). Nothing leaves the
machine unless the user turns on the relay or Hub.
</content>
