# Paseo architecture

Paseo is a client/server system for running, monitoring, and steering local AI
coding agents from any device. The daemon owns the agents and the filesystem; the
clients are thin observers that connect over one WebSocket protocol. Code never
leaves the machine unless the user opts into the relay or Hub.

Source of truth in the repo: [`docs/architecture.md`](../../docs/architecture.md).
This report restates and verifies it as a standalone onboarding document.

## 1. System overview

```
┌─────────────┐    ┌─────────────┐    ┌─────────────┐
│  Mobile App │    │     CLI     │    │ Desktop App │
│   (Expo)    │    │ (Commander) │    │ (Electron)  │
└──────┬──────┘    └──────┬──────┘    └──────┬──────┘
       │   WebSocket      │  WebSocket       │  managed subprocess
       │  (direct/relay)  │  (direct)        │  + WebSocket
       └───────────┬──────┴──────────────────┘
                   │
            ┌──────▼──────┐
            │   Daemon    │  packages/server (Node.js)
            └──────┬──────┘
   ┌───────┬───────┼────────┬────────┬────────┐
┌──▼──┐ ┌──▼──┐ ┌──▼──┐ ┌───▼──┐ ┌───▼─┐ ┌────▼─┐
│Claude│ │Codex│ │Copilot│ │OpenCode│ │ Pi │ │ OMP │   agent provider adapters
└─────┘ └─────┘ └──────┘ └───────┘ └────┘ └─────┘
```

Three deployment models (`docs/architecture.md` "Deployment models"):

1. **Local daemon** (default): `paseo daemon start` on `127.0.0.1:6767`.
2. **Managed desktop**: Electron launches and supervises its own bundled daemon.
3. **Remote + relay**: daemon behind a firewall, reached through the E2EE relay.

## 2. Packages (npm workspace monorepo)

| Package                                                                                        | Role                                                                                                                 |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `packages/server`                                                                              | The daemon. Agent lifecycle, WebSocket API, git/worktree, persistence, MCP, relay/Hub transports, plugins.           |
| `packages/protocol`                                                                            | Wire schemas (Zod), binary frame codecs, endpoint parsing, shared types. Depended on by everyone; depends on no one. |
| `packages/client`                                                                              | Daemon WebSocket driver + `PaseoClient`/`PaseoApi` SDK facade.                                                       |
| `packages/app`                                                                                 | Cross-platform Expo client (iOS, Android, web, and the shared UI the desktop renders).                               |
| `packages/cli`                                                                                 | Commander.js CLI (`paseo run/ls/logs/wait/daemon/...`). Same protocol as the app.                                    |
| `packages/desktop`                                                                             | Electron wrapper; can spawn and auto-manage its own daemon.                                                          |
| `packages/relay`                                                                               | Optional E2EE relay transport (Noise NK).                                                                            |
| `packages/website`                                                                             | Marketing site (paseo.sh), TanStack Router + Cloudflare Workers.                                                     |
| `packages/plugin`                                                                              | Plugin SDK (`@getpaseo/plugin`) shared by daemon and app.                                                            |
| `packages/highlight`, `packages/react-native-enriched-markdown`, `packages/expo-two-way-audio` | Supporting libraries (syntax highlight, markdown renderer fork, voice).                                              |

The layering rule: `protocol` is the floor. `client`, `server`, `app`, `cli` all
import protocol. `client` does not import `server`. Desktop and CLI import server
capabilities through explicit subpaths (`@getpaseo/server/daemon-control`,
`/configuration`, `/process`) so a supervising process does not pull in the whole
daemon runtime.

## 3. The daemon

`packages/server` is the heart. It:

- Listens for WebSocket connections and runs the hello handshake.
- Manages agent lifecycle (create, run, stop, resume, archive) via `AgentManager`.
- Streams agent output through a timeline model.
- Exposes the Paseo tool catalog to agents (transport-neutral, with MCP as one adapter).
- Owns git observation, workspace/worktree provisioning, and diffs.
- Optionally connects outbound to a relay and/or a Hub.
- Optionally serves the browser web client from the same HTTP server.

Key modules (verified in `packages/server/src/server/`):

| Module                                                               | Responsibility                                                                    |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `bootstrap.ts`                                                       | Daemon init: HTTP server, WS server, agent manager, storage, relay, plugins.      |
| `websocket-server.ts`                                                | Connection management, hello handshake, admission, binary frame routing.          |
| `session.ts`                                                         | Per-client session state, subscriptions, terminal/agent operations.               |
| `agent/agent-manager.ts`                                             | Agent lifecycle state machine, timeline tracking, subscriber fan-out.             |
| `agent/agent-storage.ts`                                             | File-backed JSON agent records under `$PASEO_HOME/agents/`.                       |
| `agent/providers/`                                                   | Provider adapters (Claude/Codex/Copilot/OpenCode/Pi/OMP/ACP).                     |
| `agent/mcp-server.ts`                                                | MCP adapter registering the Paseo tool catalog.                                   |
| `authorization/`                                                     | Semantic permission requirements per RPC (see [auth.md](auth.md)).                |
| `worktree-core.ts`, `utils/worktree.ts`, `paseo-worktree-service.ts` | Worktree creation/placement (see [worktree-lifecycle.md](worktree-lifecycle.md)). |
| `workspace-registry.ts`, `workspace-registry-model.ts`               | Workspace/project registries and placement.                                       |
| `directory-sync/`                                                    | Daemon-global latest-state sequences for projects, workspaces, agents.            |
| `database/`                                                          | SQLite (`paseo.db`): agent timelines and message queues.                          |
| `relay-transport.ts`, `relay-runtime.ts`                             | Outbound relay connection with E2E encryption.                                    |
| `hub/`                                                               | Outbound Hub relationship.                                                        |
| `plugins/`                                                           | Plugin subprocess lifecycle, hooks, surfaces.                                     |
| `schedule/`                                                          | Cron-based scheduled agents.                                                      |

Terminals do **not** run in the daemon process. Their PTYs live in a detached
terminal-worker process that survives daemon restarts
(`docs/terminal-worker.md`).

## 4. WebSocket protocol

All clients speak one protocol over a single connection that mixes JSON text
frames and a small binary framing for terminal and file streams. Schemas live in
`packages/protocol/src/messages.ts`.

**Handshake.** Client sends `hello` (`clientId`, `clientType` ∈
`mobile|browser|cli|mcp`, `protocolVersion`, optional `auth`, `capabilities`). The
server replies with one `status.server_info` carrying `serverId`, `version`,
`features`, and `capabilities`. There is no separate welcome message.

**Envelopes.** Top-level frames are `hello`, `ping`/`pong`, `recording_state`, and
`session` (which wraps the rich union of session messages). Liveness is an
application-level `ping`/`pong` every ~10s, with a lease the daemon enforces.

**RPC style.** Request/response pairs correlated by `requestId`; failures return
`rpc_error`. New RPCs use dotted names with `.request`/`.response` suffixes
(`workspace.create.request` ↔ `workspace.create.response`); older flat names
(`create_agent_request`) persist and migrate over time
(`docs/rpc-namespacing.md`).

**Notable session messages.** `agent_update`, `agent_stream`, `workspace_update`,
`agent_permission_request`/`_resolved`, `checkout_*` for git, terminal
subscribe/input/capture, voice/dictation streams.

**Binary frames.** Terminal I/O is decoded by `decodeTerminalStreamFrame`
(`shared/binary-frames/terminal.ts`): 1-byte opcode (Output/Input/Resize/Snapshot),
1-byte slot, variable payload. A separate file-transfer framing streams downloads
and uploads. Plugin binary payloads use opcodes `0x20`–`0x2f`.

**Compatibility.** Wire schemas are append-only: add optional fields, never remove,
never narrow, never require; no `.transform()`/`.catch()`/`.preprocess()` on wire
schemas. Features (not the protocol) are gated once on `server_info.features.*`.
Every back-compat shim is tagged `// COMPAT(name): ...`. Full rules in
`docs/protocol-compatibility.md`.

## 5. The client library

`packages/client` owns the low-level `DaemonClient` WebSocket driver and the
higher-level `PaseoClient`/`PaseoApi` facade. `PaseoApi` is the capability-only
boundary over projects, workspaces, agents, terminals, providers, and config;
`PaseoClient` adds connection lifecycle. The app, the CLI, and plugin surfaces all
talk to the daemon through this library.

## 6. The app

`packages/app` is a React Native (Expo) app that connects to one or more daemons.

- **Routing**: Expo Router. Host-scoped routes under
  `/h/[serverId]/workspace/[workspaceId]` and `/h/[serverId]/agent/[agentId]`.
  `workspaceId` is opaque, not a path.
- **Host runtime**: `HostRuntimeController` manages saved host connections and
  reconnection. Direct TCP and relay use the ordinary transport; desktop
  socket/pipe/SSH cross an Electron-owned transport boundary.
- **Replica**: `runtime/replica-cache` + `runtime/directory-sync` cache daemon
  directory and timeline data locally (IndexedDB on web/Electron, expo-sqlite on
  native) and reconcile over the network. See [frontend.md](frontend.md).
- The composer, timeline, panels, and explorer surfaces are the main UI.

## 7. Agent lifecycle (summary)

States (`shared/agent-lifecycle.ts`): `initializing → idle ⇄ running`, with
`error` and the persisted-but-not-live `closed`. `AgentManager` is the source of
truth and broadcasts updates. Agents can spawn subagents (stamped with
`paseo.parent-agent-id`). Archive is a global soft delete (`archivedAt`) that
cascades to managed children. Full detail in `docs/agent-lifecycle.md`.

## 8. Data flow: running an agent

1. Client sends `create_agent_request` (prompt, cwd, provider, model, mode) — or
   `workspace.create.request` that carries an initial agent + prompt.
2. `Session` routes to `AgentManager.create()`.
3. `AgentManager` creates a `ManagedAgent` and initializes the provider session.
4. The provider runs and emits `AgentStreamEvent`s.
5. Events append to the agent timeline and broadcast to subscribed clients.
6. Tool calls normalize to `ToolCallDetail`.
7. Permission requests flow agent → server → client → user → server → agent.

Creation is **daemon-owned across socket lifetimes** via a creation journal
(`server/creation/`): a dropped client does not cancel accepted creation, and
idempotency keys make retries safe.

## 9. Storage

`$PASEO_HOME` defaults to `~/.paseo` (the dev repo uses `.dev/paseo-home`). Layout
verified in `docs/data-model.md`:

```
$PASEO_HOME/
├── config.json                          # Daemon config (Zod: PersistedConfigSchema)
├── server-id                            # Stable daemon id "srv_<base64url>"
├── daemon-keypair.json                  # E2EE relay keypair (mode 0600)
├── local-credential                     # Per-run local client credential (mode 0600)
├── paseo.pid                            # PID lock + published endpoint
├── paseo.db                             # SQLite: agent timelines + message queues
├── agents/{sanitized-cwd}/{agentId}.json
├── projects/{projects,workspaces,workspace-labels}.json
├── schedules/{id}.json
├── plugins/{sources.json,<id>/...}
├── runtime/managed-processes/{id}.json
├── push-tokens.json
└── daemon.log
```

Most stores are JSON validated by Zod and written atomically (temp file + rename).
There is **no migration framework** for JSON stores — forward compatibility relies
on optional fields with defaults. The SQLite database has an append-only
per-module migration list with `min_reader_version` gating.

## 10. Outbound networking and privacy

The daemon honors `HTTPS_PROXY`/`HTTP_PROXY`/`NO_PROXY`; loopback always goes
direct. There is no Paseo telemetry. The relay is zero-knowledge (routes encrypted
bytes). The Hub is an explicit opt-in outbound relationship. See
[auth.md](auth.md) and `SECURITY.md`.
</content>
