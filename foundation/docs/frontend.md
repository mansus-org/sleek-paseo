# Paseo frontend (the client app)

The client is one React Native codebase (`packages/app`, Expo) that runs on iOS,
Android, web (browser), and web (Electron desktop), talking to one or more daemons
through the client library (`packages/client`). The desktop app renders the same UI
inside an Electron shell (`packages/desktop`).

Companion repo docs: [`docs/architecture.md`](../../docs/architecture.md),
[`docs/expo-router.md`](../../docs/expo-router.md),
[`docs/mobile-panels.md`](../../docs/mobile-panels.md),
[`docs/explorer-sidebar.md`](../../docs/explorer-sidebar.md),
[`docs/design.md`](../../docs/design.md), [`docs/forms.md`](../../docs/forms.md),
[`docs/unistyles.md`](../../docs/unistyles.md).

## 1. The client library (`packages/client`)

The app never opens a socket itself; it goes through `packages/client`:

| Module                                                                                                                | Role                                                                                            |
| --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `daemon-client.ts`, `daemon-client-core.ts`                                                                           | `DaemonClient`: the WebSocket driver, RPC correlation, reconnect.                               |
| `daemon-client-transport*.ts`, `daemon-client-websocket-transport.ts`                                                 | Transport abstraction (direct WS, relay, desktop socket/pipe/SSH).                              |
| `daemon-client-relay-e2ee-transport.ts`, `daemon-client-relay-utils.ts`                                               | Relay E2EE channel.                                                                             |
| `daemon-protocol-codec*.ts`                                                                                           | Lean vs strict wire codecs.                                                                     |
| `connection/`, `creation/`, `diff/`, `hosts/`, `sync/`, `terminals/`, `timeline-subscription/`, `provider-snapshots/` | Capability-scoped SDK pieces.                                                                   |
| `index.ts`                                                                                                            | `PaseoClient` / `PaseoApi` facade (projects, workspaces, agents, terminals, providers, config). |

`PaseoApi` is the capability-only boundary; `PaseoClient` adds connection
lifecycle. Plugin surfaces borrow a `PaseoApi` over the selected host.

## 2. `packages/app/src/` — top-level map

Routing and runtime:

| Dir           | Owns                                                                                       |
| ------------- | ------------------------------------------------------------------------------------------ |
| `app/`        | Expo Router route tree (file-based routes).                                                |
| `navigation/` | Navigation helpers layered over Expo Router.                                               |
| `runtime/`    | Host connection runtime, replica cache, directory sync, websocket factory, mutation queue. |
| `hosts/`      | Saved host profiles, appearance, host-targeting for plugins.                               |
| `sync/`       | Synced-collection layer (`host-store.ts`, `react.ts`) consumed by queue/subagents.         |
| `contexts/`   | React contexts incl. `SessionContext`.                                                     |
| `stores/`     | Client-owned stores (see §5).                                                              |

Surfaces:

| Dir                                                                                                | Owns                                                                                                         |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `screens/`                                                                                         | Screen components incl. `workspace/`, `new-workspace-screen.tsx`, settings.                                  |
| `composer/`                                                                                        | The whole prompt surface: `input/`, `agent-controls/`, `queue/`, `tracks.tsx`, `task-list/`.                 |
| `timeline/`                                                                                        | Timeline reducers (`session-stream-reducers.ts`), compaction, dedup.                                         |
| `agent-stream/`, `agent-presentation/`, `agent-embed/`                                             | Rendering an agent's transcript.                                                                             |
| `panels/`, `mobile-panels/`, `window-layout/`, `workspace-tabs/`                                   | Pane/panel layout, compact vs wide.                                                                          |
| `subagents/`, `agent-queue/`                                                                       | Subagents track, queue track.                                                                                |
| `file-explorer/`, `file-pane/`, `file-panels/`                                                     | File tree, preview, file-tab panels (Markdown/HTML/Image/Source).                                            |
| `terminal/`                                                                                        | Terminal view over the binary mux channel.                                                                   |
| `git/`, `review/`                                                                                  | Diff/status surfaces, forge change requests, review drafts.                                                  |
| `tool-calls/`, `assistant-*`, `markdown`/`html-frame/`                                             | Tool-call rows, assistant content, markdown/HTML rendering.                                                  |
| `sidebar-nav/`, `components/sidebar/`, `workspace-switcher/`, `command-center/`                    | Navigation chrome.                                                                                           |
| `plugins/`                                                                                         | Host for plugin client contributions (screens, panels, sidebar items, composer items, buttons, file panels). |
| `provider-selection/`, `provider-settings/`, `agent-controls/`, `agent-profiles/`, `agent-skills/` | Provider/model/mode selection and config.                                                                    |
| `schedules/`, `background-work/`, `usage/`, `devices/`, `onboarding/`, `diagnostics/`              | Feature surfaces.                                                                                            |
| `voice/`, `audio/`, `dictation/`                                                                   | Voice/dictation.                                                                                             |
| `constants/`, `styles/`, `i18n/`, `hooks/`, `utils/`, `lib/`, `types/`                             | Shared primitives.                                                                                           |
| `desktop/`, `native/`, `polyfills/`, `fdroid/`                                                     | Platform shells and platform-specific glue.                                                                  |

## 3. Routing (Expo Router)

Route tree under `packages/app/src/app/` (verified):

```
app/
  _layout.tsx                  # root layout
  index.tsx                    # entry / restore
  welcome.tsx                  # first-run
  new.tsx                      # new workspace/agent entry
  open-project.tsx
  schedules.tsx
  sessions.tsx
  settings/                    # settings stack incl. hosts/, device-hosts/
  h/[serverId]/                # host-scoped
    workspace/[workspaceId]    # the main workspace screen
    agent/[agentId]            # an agent pane
    plugin/                    # plugin screens
```

`workspaceId` and `serverId` are opaque ids, not paths. Startup restore, remembered
workspace, and active-workspace selection are sensitive — the repo rule is to read
[`docs/expo-router.md`](../../docs/expo-router.md) before touching startup routing.
Plugin screen params ride in the route query string (`plugins/routes.ts`), not app
state, so reload/links/host-switch keep them.

## 4. State: replica + synced collections + stores

Three layers, kept distinct:

- **Replica cache** (`runtime/replica-cache`, `runtime/directory-sync`): the durable
  local mirror of daemon directory and timeline data. IndexedDB on web/Electron,
  expo-sqlite on native. Rows keyed `(serverId, kind, id)` where kind ∈
  `agent | workspace | project | timeline | checkpoint`. It is a typed persistence
  boundary — it never reads or writes UI state. Consumers request data without
  choosing memory/cache/network; the owner publishes an accepted cache hit then
  reconciles over the network. Capped at 32 MiB, evicts whole hosts LRU.
  (`docs/data-model.md#replica-row-store`.)
- **Synced collections** (`sync/`, e.g. `agent-queue/` reading `agent.queue`): a
  subscribe-while-visible collection synced by cursor; survives reload, shows on
  every client.
- **Client stores** (`stores/`): UI/session state (see §5).

The daemon side has three directory entity sequences (project/workspace/agent) with
independent monotonic cursors and one generation; the client passes persisted
cursors through `project.list`, `fetch_workspaces`, `fetch_agents` and gets latest
projections + tombstones (`docs/architecture.md`).

## 5. Stores (`packages/app/src/stores/`)

| Store                                                                                      | Owns                                            |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `session-store.ts` (+ `session-store-hooks/`)                                              | Active session/agent state.                     |
| `workspace-layout-store.ts` (+ actions/ids/persistence)                                    | Tabs, panes, sheet tabs, splits per workspace.  |
| `panel-store/`                                                                             | Right-sidebar/panel state incl. expanded paths. |
| `draft-store/`, `draft-keys.ts`                                                            | Composer drafts (`paseo-drafts`, versioned).    |
| `create-flow-store.ts`, `workspace-draft-submission-store.ts`, `add-project-flow-store.ts` | New workspace/agent/project creation flows.     |
| `navigation-active-workspace-store/`, `last-workspace-selection.ts`                        | Active/last workspace.                          |
| `sidebar-order-store.ts`, `sidebar-view-store.ts`, `sidebar-collapsed-sections-store/`     | Sidebar config.                                 |
| `provider-settings-store.ts`                                                               | Provider/model selection.                       |
| `keyboard-shortcuts-store.ts`                                                              | Bindings.                                       |

Client-persisted stores live in AsyncStorage / IndexedDB, not on the daemon. Right-
sidebar state splits **directory-backed** (keyed `(serverId, cwd)`: git
status/diff, PR status, file preview) vs **workspace-owned** (keyed `workspaceId`:
tabs, drafts, explorer expand state) — re-keying either breaks same-`cwd` sharing
(`docs/architecture.md#right-sidebar-boundary`).

## 6. Host runtime (`packages/app/src/runtime/`)

`HostRuntimeController` (`host-runtime.ts`) manages saved host connections,
reconnection, and per-host runtime state. `websocket-factory.ts` (+ `.web.ts`)
builds the transport; `frame-codecs.ts` (+ `.web.ts`) encode/decode. Direct TCP and
relay use the ordinary transport; desktop socket/pipe/SSH cross an Electron-owned
boundary (SSH only tunnels to an already-running daemon). `host-features.ts` reads
`server_info.features.*` for capability gating. `entity-mutation-queue.ts` queues
mutations around reconnect.

## 7. Platform gating

Import gates from `@/constants/platform`:

- `isWeb` — DOM APIs (`document`, `window`, `<div>`, `addEventListener`). The
  exception, not the default.
- `isNative` — native-only APIs (Haptics, push tokens, camera, `expo-av`).
- `getIsElectron()` — desktop-wrapper features (file dialogs, titlebar, updates).
- `useIsCompactFormFactor()` (from `@/constants/layout`) — layout decisions
  (overlay vs pinned sidebar, modal vs full screen, single vs split pane).

Prefer Metro file extensions over `if` branches for whole-module platform splits:
`.web.ts` / `.native.ts`, and `.electron.ts`/`.electron.tsx` for Electron-only web
(desktop sets `PASEO_WEB_PLATFORM=electron`). Hover only works on web — use
`isHovered || isNative || isCompact` for hover-to-show controls. Never use
`onPointerEnter`/`onPointerLeave` (don't fire on native iOS).

## 8. Provider/model selection UI

`provider-selection/`, `provider-settings/`, and the composer's
`agent-controls/` (`AgentControls` / `DraftAgentControls`) own provider, model,
mode, thinking, and provider-feature selection. The model catalog resolves through
the provider snapshot (`list_provider_models_request`, `provider.controls.list`).
Custom providers and profiles are configured in settings (see
`docs/custom-providers.md`, `docs/providers.md`). This is the surface a model-proxy
feature would extend (see [multi-user-integration.md](multi-user-integration.md)).

## 9. Plugin client host

`packages/app/src/plugins/` renders every plugin client contribution: screens,
sidebar header/footer items, workspace/explorer panels, Command Center items,
client slash commands, composer items, header buttons/composer pills, file panels,
and a full sidebar-view replacement. Each installation gets its own `PaseoApi`,
query client, and typed `useRpc`. This is the lowest-risk place to add new product
surfaces without forking core (`docs/plugins.md`).
</content>
