# Paseo backend (the daemon)

Everything server-side lives in `packages/server`, with wire contracts in
`packages/protocol`, remote transport in `packages/relay`, and the terminal client
in `packages/cli`. This doc maps the daemon end to end.

Companion repo docs: [`docs/architecture.md`](../../docs/architecture.md),
[`docs/data-model.md`](../../docs/data-model.md),
[`docs/rpc-namespacing.md`](../../docs/rpc-namespacing.md),
[`docs/protocol-validation.md`](../../docs/protocol-validation.md),
[`packages/server/CLAUDE.md`](../../packages/server/CLAUDE.md).

## 1. Top-level layout

`packages/server/src/`:

| Dir                             | Owns                                                                                     |
| ------------------------------- | ---------------------------------------------------------------------------------------- |
| `server/`                       | The daemon itself (everything below).                                                    |
| `services/`                     | Cross-cutting services (e.g. `forge-service.ts`).                                        |
| `tasks/`                        | Background task runners.                                                                 |
| `terminal/`                     | Terminal worker process model and PTY management.                                        |
| `executable-resolution/`        | Resolving provider/agent executables against PATH.                                       |
| `utils/`                        | Shared helpers incl. `worktree.ts`, `run-git-command.ts`, `git-repository-discovery.ts`. |
| `test-utils/`, `test-fixtures/` | Test harnesses, incl. the ad-hoc in-process daemon.                                      |

## 2. `packages/server/src/server/` — the daemon modules

Entry and boot:

| File / dir                                                  | Role                                                                                                           |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `bootstrap.ts`                                              | Daemon init: config, storage, HTTP + WS server, agent manager, relay, Hub, plugins, directory sync.            |
| `daemon-worker.ts`, `daemon-instance.ts`                    | Worker process + instance lifecycle under the supervisor.                                                      |
| `websocket-server.ts`                                       | WS connection management, hello handshake, `SessionAdmission`, binary frame routing, outbound high-water mark. |
| `session.ts`                                                | Per-client `Session`: subscriptions, agent/terminal/git operations, filtering.                                 |
| `local-credential.ts`, `session-admission-auth.ts`, `auth/` | Admission + password (see [auth.md](auth.md)).                                                                 |
| `pairing-offer.ts`, `pairing-qr.ts`, `connection-offer.ts`  | Pairing / connection offers.                                                                                   |
| `daemon-keypair.ts`, `server-id.ts`, `pid-lock.ts`          | Daemon identity and single-instance lock.                                                                      |

Config and persistence:

| File / dir                                                   | Role                                                                                                                           |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| `config.ts`, `persisted-config.ts`, `daemon-config-store.ts` | `PersistedConfigSchema`, runtime-safe reload, legacy normalization.                                                            |
| `paseo-home.ts`, `daemon-files.ts`, `atomic-file.ts`         | `$PASEO_HOME` layout + atomic JSON writes.                                                                                     |
| `database/`                                                  | SQLite (`paseo.db`): `SchemaModule`s for agent timelines and message queues, append-only migrations with `min_reader_version`. |
| `migrations/`                                                | One-time data migrations (e.g. `backfill-workspace-id`).                                                                       |

Agents (`server/agent/`):

| File / dir                                                       | Role                                                                                                             |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `agent-manager.ts`                                               | Lifecycle state machine, timeline tracking, subscriber fan-out, archive/cascade, idle-runtime cleanup.           |
| `agent-storage.ts`                                               | File-backed JSON records at `$PASEO_HOME/agents/{sanitized-cwd}/{id}.json`.                                      |
| `agent-sdk-types.ts`                                             | The `AgentClient`/`AgentSession` provider interface (`steerActiveTurn`, `canStopRuntime`, etc.).                 |
| `providers/`                                                     | Adapters: Claude (Anthropic Agent SDK), Codex (app-server), Copilot (ACP), OpenCode, Pi, OMP, generic ACP, mock. |
| `plugin-provider.ts`                                             | `PluginAgentSession` adapter for provider plugins.                                                               |
| `timeline/`, `agent-timeline-*`                                  | Owned history, rewind retirements, provider children.                                                            |
| `mcp-server.ts`, `tools/`                                        | Transport-neutral Paseo tool catalog + MCP adapter.                                                              |
| `create-agent/`, `agent-prompt.ts`, `agent-response-loop.ts`     | Creation, prompt admission, run loop.                                                                            |
| `agent-messages/`, `change-request-watches/`, `background-work/` | Message queue, forge watches, background work.                                                                   |
| `directory.ts`                                                   | Visibility/background filtering for lists.                                                                       |
| `activity-curator.ts`                                            | Fork-context row selection (`selectForkContextRows`).                                                            |

Workspaces, projects, git:

| File / dir                                                                                                                                                     | Role                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `workspace-registry.ts`, `workspace-registry-model.ts`                                                                                                         | Workspace records, `deriveWorkspaceKind`, placement policy.              |
| `workspace-reconciliation-service.ts`                                                                                                                          | Reconciles git-derived kind/branch metadata without rehoming.            |
| `project-directory-service.ts`, `project-key.ts`                                                                                                               | Project registry + cross-host `projectKey`.                              |
| `workspace-archive-operations.ts`, `workspace-archive-service.ts`                                                                                              | Archive lane, undo window, recovery.                                     |
| `workspace-git-service.ts`, `checkout-diff-*`, `diff/`                                                                                                         | Git status/diff, repo-root resolution, forge resolution.                 |
| `worktree-core.ts`, `resolve-worktree-creation-intent.ts`, `paseo-worktree-service.ts`, `worktree/commands.ts`, `worktree-session.ts`, `worktree-bootstrap.ts` | Worktree lifecycle (see [worktree-lifecycle.md](worktree-lifecycle.md)). |
| `workspace-service-port-allocator.ts`, `workspace-service-env.ts`                                                                                              | Service port allocation for workspace scripts.                           |
| `workspace-labels/`                                                                                                                                            | Host-local label catalog + journaled assignment commits.                 |

Authorization and routing:

| File / dir                     | Role                                                                                  |
| ------------------------------ | ------------------------------------------------------------------------------------- |
| `authorization/`               | Per-RPC permission requirement map + `SessionAuthorization` (see [auth.md](auth.md)). |
| `directory-sync/`              | Daemon-global monotonic sequences for projects/workspaces/agents + tombstones.        |
| `owned-subscriptions`, `sync/` | Owned-subscription delivery boundary.                                                 |
| `connected-hosts/`             | Daemon-to-daemon links, routed virtual sessions, grant intersection.                  |
| `creation/`                    | Creation journal: identity + execution across socket lifetimes, idempotency keys.     |
| `message-receipts/`            | Delivery receipts for messages/creation.                                              |

Transports and integrations:

| File / dir                                                                             | Role                                                                                                   |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `relay-transport.ts`, `relay-runtime.ts`                                               | Outbound E2EE relay (Noise NK).                                                                        |
| `hub/`                                                                                 | Outbound Hub relationship (enroll, WS, `hub.execute`).                                                 |
| `network-tunnel/`, `tunnels/`                                                          | Service tunnels and public endpoints (`cloudflared`, `tailscale`).                                     |
| `push/`                                                                                | Expo push tokens + notification dispatch.                                                              |
| `plugins/`                                                                             | Plugin subprocess lifecycle, hooks (`addHook`), surfaces, worktree managers, usage sources, providers. |
| `schedule/`                                                                            | Cron-based scheduled agents.                                                                           |
| `browser-tools/`, `file-explorer/`, `file-download/`, `file-upload/`, `file-observer/` | Browser automation, file tree, transfers, recursive watcher.                                           |
| `speech/`, `dictation/`, `voice-*`                                                     | STT/TTS and realtime voice.                                                                            |
| `web-ui.ts`                                                                            | Serves the bundled browser web client from the daemon HTTP server.                                     |

## 3. Startup and supervision

The **supervisor** (`Paseo Supervisor` process) launches a daemon **worker** and
alone publishes the ready worker's bound endpoint in `$PASEO_HOME/paseo.pid`,
clearing it before respawn. CLI home selection trusts only that live record. Worker
restart retains supervisor args/env and rereads config; package updates do not
refresh running supervisor code (`docs/architecture.md`, `docs/data-model.md`).

## 4. WebSocket protocol and validation

Schemas live in `packages/protocol/src/messages.ts`. Inbound frames are validated
by generated zod-aot validation (`docs/protocol-validation.md`); wire schemas stay
pure (no transforms). RPCs correlate by `requestId`; new ones use dotted
`.request`/`.response` names (`docs/rpc-namespacing.md`). The authorization map
(`authorization/operation-permissions.ts`) is `satisfies Record<Operation,
PermissionRequirement>`, so every inbound and outbound message must declare a
permission or the build fails.

## 5. Persistence summary

- **JSON stores** (Zod-validated, atomic temp+rename): `config.json`, project and
  workspace registries, schedules, push tokens, plugin sources, managed processes.
  No migration framework — optional fields with defaults carry forward.
- **SQLite** (`paseo.db`, `node:sqlite`, WAL, mode `0600`): agent timelines
  (`timeline_*` tables, one chunk per source event) and agent message queues.
  Store methods map to one SQL statement/transaction; callers never hand-roll
  read-merge-write loops.

## 6. Agent providers

Each provider implements `AgentClient` (`agent/agent-sdk-types.ts`) in
`agent/providers/`. The provider registry (`provider-registry.ts`) declares core
providers and capabilities (`steerActiveTurn`, `canStopRuntime`, `launchWrap`,
`supportsNativePaseoTools`). Providers handle their own auth, support session
resume via a `PersistenceHandle`, normalize tool calls to `ToolCallDetail`, and
expose modes (plan/default/full-access). Native-tools providers receive the Paseo
tool catalog directly; MCP-only providers get the same tools via the MCP fallback.

## 7. MCP and the agent tool catalog

`agent/tools/` is the transport-neutral catalog (workspaces, agents, permissions,
automation, browser). `agent/mcp-server.ts` registers it with the MCP SDK and
serves `/mcp/agents`. Agents launch other agents through the agent-scoped
`create_agent` tool (stamps `paseo.parent-agent-id`); connected-host delegation
accepts a `serverId` (`docs/connected-hosts.md`).

## 8. CLI (`packages/cli`)

Commander.js, Docker-style. Talks to the daemon over the same protocol via
`@getpaseo/client`. Command groups: `agent`, `daemon`, `terminal`, `script`,
`schedule`, `heartbeat`, `project`, `workspace`, `permit`, `provider`, plus
top-level `ls`/`run`/`logs`/`wait`. `--host` targets another daemon; `--home`
selects a local daemon home.

## 9. Relay (`packages/relay`)

Client and daemon channels with identical APIs (`openClientSecureChannel`,
`openDaemonSecureChannel`). Zero-knowledge: routes encrypted bytes. The production
relay is a separate Elixir service (`getpaseo/paseo-relay`); the Cloudflare
implementation in this repo is retained legacy. See [auth.md](auth.md) and
`docs/relay-endpoint-security.md`.
</content>
