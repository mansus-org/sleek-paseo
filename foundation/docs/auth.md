# Paseo authentication and authorization

Two separate questions:

- **Authentication** — how a connecting client proves who it is to the daemon.
- **Authorization** — what that proven identity is allowed to do.

Repo sources: [`docs/permissions.md`](../../docs/permissions.md),
[`docs/connected-hosts.md`](../../docs/connected-hosts.md),
[`docs/hub.md`](../../docs/hub.md),
[`docs/relay-endpoint-security.md`](../../docs/relay-endpoint-security.md),
[`SECURITY.md`](../../SECURITY.md).

## 0. The single most important fact

**Today, every direct session resolves to one hardcoded principal, `"owner"`,
holding every permission.** This is not a guess — it is what
`resolveSessionAdmission` returns
(`packages/server/src/server/session-admission-auth.ts`):

```ts
// unprotected, local_credential, and password all produce:
admission: { principalId: "owner", permissions: OWNER_PERMISSIONS, authMethod: ... }
```

`OWNER_PERMISSIONS` is the full permission list
(`packages/server/src/server/authorization/index.ts:23`:
`export const OWNER_PERMISSIONS = DAEMON_PERMISSIONS`). So the daemon is built as a
**single-owner machine**: whoever can authenticate at all gets everything. The
richer principal/credential/grant model described below is designed and partly
wired (the permission _table_ is real and enforced per RPC), but direct admission
does not yet mint distinct, attenuated principals. The paths that _do_ create other
principals are **pairing invitations** and the **Hub** service principal.

This is the linchpin for multi-user work — see
[multi-user-integration.md](multi-user-integration.md).

## 1. Authentication

### 1.1 Direct connections (local + LAN + relay-tunneled)

`resolveSessionAdmission` (`session-admission-auth.ts`) decides admission from the
`hello.auth` credential, the configured password hash, and the local credential:

| Case                                                                               | Result                                             |
| ---------------------------------------------------------------------------------- | -------------------------------------------------- |
| `auth.kind === "localCredential"` and token matches `$PASEO_HOME/local-credential` | admit as `owner`, `authMethod: "local_credential"` |
| local credential present but wrong, and a password is set                          | reject `incorrect_password`                        |
| no password hash configured                                                        | admit as `owner`, `authMethod: "unprotected"`      |
| password set, no credential                                                        | reject `password_required`                         |
| password set, `auth.kind === "password"` and bcrypt matches                        | admit as `owner`, `authMethod: "password"`         |
| otherwise                                                                          | reject `incorrect_password`                        |

- **Local credential** (`local-credential.ts`): 32 random bytes written mode `0600`,
  rotated before each listen and deleted on shutdown. This is how the desktop app
  and CLI on the same machine authenticate without a password. Compared with a
  constant-time match (`matchesLocalCredential`).
- **Password** (`auth/daemon-password-store.ts`): optional bcrypt hash in
  `config.json` under `daemon.auth.password`. `auth/password-attempt-limiter.ts`
  throttles guesses; a throttled attempt is rejected as `throttled`.
- **Unprotected**: a loopback daemon with no password admits any client as owner.
  The local trust boundary is deliberate — see `SECURITY.md#local-daemon-trust-boundary`.

Origin and hostname defenses against DNS rebinding live in `hostnames.ts` and the
`websocket-server.origin` checks; `daemon.hostnames` and `daemon.trustedProxies`
in config govern them.

### 1.2 Pairing (adding a device or a narrower principal)

A **pairing invitation** is an expiring, single-use exchange that _creates_ a
principal and credential with the permissions its issuer selects
(`docs/permissions.md`). Code: `pairing-offer.ts`, `pairing-qr.ts`,
`daemon.get_pairing_offer.request` (requires `access.manage`). Pairing over the
relay transfers the daemon's public key via QR so the client can open an E2EE
channel. This is the one direct path that is designed to mint a principal other
than `owner` with attenuated permissions.

### 1.3 Relay (remote access) — transport encryption, not identity

The relay (`packages/relay`, `relay-transport.ts`) is a zero-knowledge bridge: it
routes encrypted bytes and cannot read content. Updated peers negotiate a **Noise
`NK`** session with per-record counters. By default the daemon refuses the legacy
NaCl `box` handshake unless `daemon.relay.requireProtectedSecurity` is explicitly
`false` (`docs/relay-endpoint-security.md`). The daemon's relay identity is the
libsodium box keypair in `daemon-keypair.json` (`daemon-keypair.ts`, mode `0600`,
regenerated if unreadable). The relay authenticates the _channel_; the session
inside it still goes through `resolveSessionAdmission`, so relay access is not
authority by itself.

### 1.4 Connected hosts (daemon-to-daemon)

A daemon A can connect to daemon B (`paseo --host A host`, or `paseo.hosts`).
Credentials live in A's `hosts.json` (mode `0600`). B admits A's virtual sessions
under the physical link principal and **intersects** forwarded caller grants with
that link's current authority — a routed API can never exceed the link
(`docs/connected-hosts.md#ownership-and-authority`). A routed call cannot select a
second hop. Code: `connected-hosts/`.

### 1.5 Agent provider auth is out of scope

Paseo does **not** manage provider API keys. Each provider adapter handles its own
authentication (that is why the repo rule is "never add auth checks to tests —
agent providers handle their own auth"). The daemon's auth is about client→daemon
access, not model credentials.

## 2. Authorization

### 2.1 The permission set

Nine semantic permissions, defined once in
`packages/protocol/src/daemon-permissions.ts`:

| Permission          | Authority (`docs/permissions.md`)                                      |
| ------------------- | ---------------------------------------------------------------------- |
| `daemon.read`       | Status, diagnostics, config read, provider info                        |
| `daemon.manage`     | Restart, update, config changes, providers, skills, plugins            |
| `tunnel.manage`     | Relay, Hub, service tunnels, public endpoints, connected hosts         |
| `access.manage`     | Pairing invitations, principals, credentials, grants, revocation       |
| `workspace.read`    | Projects, workspaces, agents, timelines, files, diffs, terminal output |
| `workspace.write`   | Prompts, agent control, files, terminals, git ops, scripts             |
| `workspace.manage`  | Create/rename/archive/remove projects and workspaces                   |
| `automation.manage` | Schedules, heartbeats, loops                                           |
| `hub.execute`       | Agent lifecycle, workspace titling, observation, recovery (for Hub)    |

Rules: permissions are **additive allows** (missing authority denies; there is no
deny precedence). A delegating principal can grant only what it already has; a
session may attenuate but never widen. `Owner/operator/viewer` are **UI presets
expanded into explicit permissions — never persisted as roles**
(`authorization/index.ts` has no role storage). Permissions are daemon-wide today;
the `Grant` type reserves a `resource: { kind: "workspace"; ids }` shape for future
per-workspace scoping, but it is not enforced yet.

### 2.2 How it is enforced

`SessionAuthorization` (`authorization/index.ts`) holds the session's permission
set and checks each message:

```ts
allowsInbound(msg)  → allows(requiredPermissionForInbound(msg.type))
allowsOutbound(msg) → allows(requiredPermissionForOutbound(msg))
```

The requirement map is `authorization/operation-permissions.ts`:
`INBOUND_PERMISSION` and `OUTBOUND_PERMISSION` map **every** RPC type to its
requirement, `satisfies Record<InboundOperation, PermissionRequirement>` /
`Record<OutboundOperation, ...>` so a new RPC fails to compile until it declares a
permission. A requirement is one of:

- `null` — always allowed (handshake-ish: `ping`, `subscription.release.request`,
  `hosts.link.*`).
- a single permission (`"workspace.read"`).
- an array — **any one** suffices (`["workspace.write", "hub.execute"]`, the common
  shape that lets Hub do agent work).
- `{ all: [...] }` — **all** required (e.g.
  `daemon.auth.password.set.request` needs `{ all: ["daemon.manage", "access.manage"] }`).

Representative mappings (verified in `operation-permissions.ts`):

| RPC                                                                               | Requires                           |
| --------------------------------------------------------------------------------- | ---------------------------------- |
| `daemon.get_status.request`                                                       | `daemon.read`                      |
| `set_daemon_config_request`, `restart_server_request`                             | `daemon.manage`                    |
| `create_agent_request` / `agent.create.request`                                   | `workspace.write` or `hub.execute` |
| `send_agent_message_request`                                                      | `workspace.write` or `hub.execute` |
| `fetch_agents_request`, `project.list.request`                                    | `workspace.read` or `hub.execute`  |
| `workspace.create.request`                                                        | `workspace.manage`                 |
| `create_paseo_worktree_request`, `paseo_worktree_archive_request`                 | `workspace.manage`                 |
| `project.add/create_directory/rename/remove.request`                              | `workspace.manage`                 |
| `schedule/*`, `loop/*`                                                            | `automation.manage`                |
| `plugin.*`                                                                        | `daemon.manage`                    |
| `hosts.add/update/remove.request`, `hub.management.daemon.connect.request`        | `tunnel.manage`                    |
| `daemon.clients.list.request`, `hub.management.daemon.permissions.update.request` | `access.manage`                    |
| `daemon.get_pairing_offer.request`                                                | `access.manage`                    |

Note there is no dedicated "agent" vs "terminal" split: both use `workspace.write`
because both can execute code and mutate the workspace, so a separate boundary
would claim isolation the daemon cannot enforce (`docs/permissions.md`).

### 2.3 Principals and credentials

- A **principal** is the durable identity the daemon authorizes.
- A **credential** proves a device or service represents a principal (so you can
  rotate credentials, attach multiple devices, revoke a Hub user — without
  inventing daemon user accounts).
- A **pairing invitation** is neither: a single-use exchange that creates both.

`daemon.clients.list.request` (requires `access.manage`) exposes connected
clients/principals. Keep in mind §0: direct admission currently only ever produces
the `owner` principal.

## 3. Hub authority

The Hub (`docs/hub.md`, `server/hub/`) is an explicit opt-in, daemon-outbound
relationship (`paseo hub connect`). It does **not** use the relay. The Hub
authenticates as a **service principal** and, by default, has **no** daemon
permissions. Granting `hub.execute` lets workflows triggered from GitHub, Slack,
Discord, Linear, etc. create workspaces and run agents. The daemon treats Hub user
and role identifiers as **opaque external subjects** — it does not interpret
accounts, organizations, or roles. When granted `access.manage`, the Hub may create
and revoke linked daemon principals, but the daemon never models roles itself.

This is the only place in Paseo today where "many external users" map onto one
daemon, and it does so by projecting them all through one service principal plus
opaque IDs the daemon ignores.

## 4. Relay E2EE modes and close codes

From `docs/relay-endpoint-security.md`: protected mode is Noise NK with per-record
counters; `requireProtectedSecurity` (default on) refuses legacy NaCl box.
Capability negotiation preserves frame kind (text plaintext → base64 ciphertext
text frames; binary plaintext → raw ciphertext binary frames; mixed-version peers
stay base64-only). Self-hosted relays opt into TLS via `daemon.relay.useTls` /
`PASEO_RELAY_USE_TLS`, with the public-facing setting overridable by
`daemon.relay.publicUseTls`. Hub rejection or relay close code `4403` permanently
revokes the local Hub relationship.

## 5. Summary table

| Concern                    | Mechanism                                | Code                                                           |
| -------------------------- | ---------------------------------------- | -------------------------------------------------------------- |
| Local same-machine auth    | rotating local credential                | `local-credential.ts`                                          |
| Password auth              | bcrypt hash + throttle                   | `auth/daemon-password-store.ts`, `password-attempt-limiter.ts` |
| Admission decision         | returns `owner` + OWNER_PERMISSIONS      | `session-admission-auth.ts`                                    |
| Permission set             | 9 semantic permissions                   | `protocol/src/daemon-permissions.ts`                           |
| Per-RPC enforcement        | requirement map + `SessionAuthorization` | `authorization/`                                               |
| New principal (attenuated) | pairing invitation                       | `pairing-offer.ts`, `pairing-qr.ts`                            |
| Remote transport           | Noise NK E2EE                            | `packages/relay`, `relay-transport.ts`, `daemon-keypair.ts`    |
| Daemon-to-daemon           | link principal + grant intersection      | `connected-hosts/`                                             |
| External many-user trigger | Hub service principal + opaque subjects  | `server/hub/`                                                  |

</content>
