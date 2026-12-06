# Worktree integration and lifecycle

A **worktree** in Paseo is a git worktree — any working directory that
`git worktree list` reports. Paseo can create and own its own worktrees (under
`$PASEO_HOME/worktrees/`) so that a task runs on an isolated branch without
disturbing the user's main checkout, and it cleans those up when the work is done.

This doc traces a Paseo-owned worktree from creation to removal, with verified
code references. Terminology authority: [`docs/glossary.md`](../../docs/glossary.md).
Workspace/placement model: [`docs/data-model.md`](../../docs/data-model.md).

## 1. The three nouns: workspace, worktree, isolation

These are deliberately distinct (`docs/glossary.md`):

- **Workspace** — Paseo's unit of work: one `cwd` on one daemon, belonging to one
  project, with its own tabs/agents/terminals. Opaque id `wks_<hex>`. Many
  workspaces can share one directory, and several workspaces can live in one
  worktree.
- **Worktree** — the git working directory. A `workspaceKind` value. Paseo owns
  the ones it creates under `$PASEO_HOME/worktrees/`; worktrees made by hand with
  `git worktree add` are listed but never removed by Paseo.
- **Isolation** — the _create-time intent_, not a stored property. Three choices on
  the New Workspace screen: **Project directory** (`local`), **New worktree**
  (`worktree`), **Existing worktree** (`local` pointed at an existing worktree
  path). On the wire this is `source.kind: "directory" | "worktree"`.

`Workspace kind` (`"directory" | "local_checkout" | "worktree"`) is **derived** from
the cwd's git reality by `deriveWorkspaceKind`
(`workspace-registry-model.ts`), not stored from the user's choice.

## 2. The workspace record fields that back a worktree

From the workspace registry (`$PASEO_HOME/projects/workspaces.json`,
`docs/data-model.md`):

| Field                  | Meaning for worktrees                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cwd`                  | Exact execution directory. May be a subdirectory inside the worktree.                                                                                   |
| `worktreeRoot`         | Backing checkout root. Differs from `cwd` for an exact subproject. **Persisted even after the worktree is deleted** so restore can reproduce placement. |
| `mainRepoRoot`         | The main repository root, independent of `cwd` and `worktreeRoot`. Used to recreate the worktree on restore.                                            |
| `isPaseoOwnedWorktree` | Whether Paseo may remove/recreate the backing `worktreeRoot`. The removal safety gate.                                                                  |
| `baseBranch`           | Base ref retained across archive/restore. Branch-off stores exact refs.                                                                                 |
| `branch`               | Current git branch (separate from the display name).                                                                                                    |
| `kind`                 | Derived `worktree` for worktree-backed workspaces.                                                                                                      |

`WorkspaceProvisioningService` owns all registry writes, so directory opens, agent
imports, and worktree creation enter through one service rather than constructing
records independently (`docs/data-model.md`).

## 3. Where worktrees live on disk

`resolvePaseoWorktreesBaseRoot` / `getPaseoWorktreesRoot`
(`packages/server/src/utils/worktree.ts`) resolve the base root: the config value
`worktrees.root` if set, otherwise `$PASEO_HOME/worktrees`. `computeWorktreePath`
and `resolveDefaultWorktreePath` compute a specific worktree path from the base
root plus a validated slug. `deriveWorktreeProjectHash` namespaces worktrees per
project under that root.

Config (`config.json`, `docs/data-model.md`):

```jsonc
"worktrees": {
  "root": "/optional/custom/root",        // defaults to $PASEO_HOME/worktrees
  "servicePorts": { "range": "3000-4000", "portScript": "..." }
}
```

## 4. Creation

The create flow has two layers:

- **Intent resolution** — `resolve-worktree-creation-intent.ts`
  (`resolveWorktreeCreationIntent`) turns a request into a `WorktreeCreationIntent`
  discriminated union:
  - `branch-off` — start a new branch from a base ref.
  - `checkout-branch` — check out an existing branch.
  - `checkout-change-request` / `checkout-github-pr` — check out a forge change
    request / PR head.
- **Core creation** — `createWorktreeCore` (`packages/server/src/server/worktree-core.ts`):
  1. Runs under git command priority `"high"` (`runWithGitCommandPriority("high", …)`),
     the lane reserved for worktree creation and archive (`docs/data-model.md`).
  2. Resolves the repo root (`resolveWorktreeRepoRoot` → `WorkspaceGitService.resolveRepoRoot`).
  3. Derives the intent (defaulting a bare change-request to checkout; a bare
     request to `branch-off` with a generated `mnemonic-id` slug).
  4. Resolves the forge (`resolveForge`; unknown remote falls back to GitHub, the
     wire-default forge — otherwise a non-github forge target throws
     `UnsupportedForgeCheckoutTargetError`).
  5. Normalizes the slug (`validateBranchSlug` / `slugify`) and computes the path.
  6. Fires the `worktree.create.before` plugin hook, which may rewrite slug, base,
     and branch (`describeCreationRequest` → hook → `creationIntentFromRequest`).
  7. Creates the worktree, either through a registered plugin **worktree manager**
     (`runPluginWorktreeManagerCheckout`) or the built-in `createWorktree`.
  8. For untrusted sources (fork change requests) stamps
     `setPaseoWorktreeUntrustedSource` onto the worktree metadata.

The service wrapper `createPaseoWorktree` (`paseo-worktree-service.ts`) composes
this with provisioning and first-agent branch auto-naming
(`attemptFirstAgentBranchAutoName`). On failure it rolls back with
`removeReason: "rollback"` (`rollbackCreatedPaseoWorktree`).

**Branch off vs check out** (`docs/glossary.md`): branches default to branch-off,
PRs default to check out; the user can switch either. Git holds a branch in one
worktree at a time, so checking out a branch another worktree already holds sends
the user to that worktree instead of cloning it.

### Plugin override

A plugin can take over creation/removal/restoration with
`server.registerWorktreeManager({ create, remove?, restore? })`
(`docs/plugins.md`). It runs after `worktree.create.before` and before
`worktree.create.after`, with a 120s timeout. Paseo snapshots existing worktree
paths first so a manager cannot adopt a pre-existing directory as Paseo-owned, and
records `worktreeManagerPluginId` in `paseo/worktree.json` and on the workspace
record. The built-in `worktree-include` plugin copies gitignored files selected by
`.worktreeinclude` through `worktree.create.after`.

## 5. Ownership marker

`isPaseoOwnedWorktreeCwd` and `readWorktreeRegistration`
(`utils/worktree.ts`) read the marker that proves Paseo owns a worktree. Ownership
checks prefer the marker-verified worktree root over the legacy path shape, so a
plugin can place a worktree several directories below the default root and Paseo
still recognizes it (`docs/plugins.md`). `listGitWorktrees` lists everything git
reports; `listPaseoWorktrees` filters to Paseo-owned ones.

## 6. Lifecycle and the RPC/CLI surface

| Operation                  | RPC                                                                                   | Permission         | Notes                                     |
| -------------------------- | ------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------- |
| Create worktree workspace  | `workspace.create.request` (`source.kind: "worktree"`)                                | `workspace.manage` | Modern path.                              |
| Create worktree (legacy)   | `create_paseo_worktree_request`                                                       | `workspace.manage` |                                           |
| List worktrees             | `checkout.worktrees.list.request` (`listGitWorktrees`), `paseo_worktree_list_request` | `workspace.read`   | Gated on `features.checkoutWorktreeList`. |
| Archive worktree workspace | `archive_workspace_request`, `paseo_worktree_archive_request`                         | `workspace.manage` | Soft-delete + conditional removal.        |
| Restore                    | `workspace.recovery.restore.request`                                                  | `workspace.manage` | Recreates the worktree.                   |

CLI: `paseo workspace create/ls/rename/archive`, plus a hidden legacy
`paseo worktree create/ls/archive` compatibility alias (`docs/architecture.md`).

Agents cannot place worktrees directly: legacy agent `git`/`worktreeName` inputs
and hidden MCP worktree placement are rejected with workspace-creation guidance
(`docs/agent-lifecycle.md`). Worktree creation is a workspace operation; agent
creation reuses an existing workspace unless a new one is explicitly requested.

## 7. Archive and removal

Archive is a workspace lifecycle, separate from agent archive
(`docs/agent-lifecycle.md`, `docs/data-model.md`):

- Archiving a workspace sets `archivedAt` and runs teardown from the exact `cwd`,
  but **removes the backing `worktreeRoot` only after its last active reference
  disappears** — several workspaces can share one worktree, so the directory is
  deleted only when no active workspace still references it.
- Removal is `deletePaseoWorktree` (`utils/worktree.ts`). Before removing, Paseo
  saves kept commits under `refs/paseo/kept-commits/<sha>` (plugin-manager path)
  so work is not silently lost.
- One archive lane per workspace, shared by every connection
  (`workspace-archive-operations.ts`). Archive and undo race deterministically by
  arrival order: an undo sent right behind its archive still cancels it.
- **Deleting the worktree directory is the point of no return**: an undo after that
  recreates the worktree through workspace recovery.
- `autoArchive` agents (`create_agent_request.autoArchive`) archive after the first
  terminal turn; when the agent owns an isolated workspace, the workspace is
  archived too and the managed worktree removed once its final reference is gone.

Teardown commands come from `paseo.json` via `getWorktreeTeardownCommands` /
`getWorktreeTeardownTimeoutMs`; setup from `getWorktreeSetupCommands` /
`runWorktreeSetupCommands` and `getWorktreeTerminalSpecs`.

## 8. Recovery

Because `worktreeRoot`, `mainRepoRoot`, and `baseBranch` persist on the workspace
record after deletion, worktree recovery can recreate the backing checkout from
`mainRepoRoot` and then restore the relative path from `worktreeRoot` to `cwd`
(`docs/data-model.md`). `workspace.recovery.inspect.request` /
`.restore.request` drive this; the route asks the daemon for authoritative recovery
state rather than inferring workspace lifecycle from an agent's `archivedAt`.

## 9. Git process discipline

Every git command runs through `createRunGitCommand` with a priority lane: `high`
(worktree creation and archive), `normal` (anything a caller waits on, e.g. diffs),
`background` (reconciliation, watcher-triggered refreshes, fetches). Daemon fan-out
must use `background` — one rescan over ~90 worktrees queues 1000+ commands and
would otherwise starve the normal lane (`docs/data-model.md`). Limits:
`daemon.git.maxProcessesPerSecond` (default 64) and `maxProcessConcurrency`
(default 8).

## 10. Function reference (verified)

All in `packages/server/src/utils/worktree.ts` unless noted:

| Function                                                                                     | Role                                       |
| -------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `resolvePaseoWorktreesBaseRoot`, `getPaseoWorktreesRoot`                                     | Resolve the worktrees base root            |
| `computeWorktreePath`, `resolveDefaultWorktreePath`                                          | Compute a specific worktree path           |
| `deriveWorktreeProjectHash`                                                                  | Per-project namespacing under the root     |
| `createWorktree`                                                                             | Built-in worktree creation (overloaded)    |
| `createWorktreeCore` (`server/worktree-core.ts`)                                             | Orchestrates intent → hook → create        |
| `createPaseoWorktree` (`server/paseo-worktree-service.ts`)                                   | Service wrapper + provisioning + auto-name |
| `resolveWorktreeCreationIntent` (`server/resolve-worktree-creation-intent.ts`)               | Request → intent union                     |
| `prepareWorktreeBranchOff`, `fetchFirstAvailableRef`                                         | Branch-off base prep / ref fetch           |
| `isPaseoOwnedWorktreeCwd`, `readWorktreeRegistration`                                        | Ownership marker checks                    |
| `listGitWorktrees`, `listPaseoWorktrees`                                                     | Enumerate worktrees                        |
| `deletePaseoWorktree`, `rollbackCreatedPaseoWorktree`                                        | Removal / create-failure rollback          |
| `getWorktreeSetupCommands`/`Teardown`/`TerminalSpecs`, `runWorktreeSetupCommands`/`Teardown` | Setup/teardown from `paseo.json`           |

</content>
