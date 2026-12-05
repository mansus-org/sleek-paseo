---
name: integrate
description: Merge a finished sub-worker's sub-branch back into the ticket branch. Use during build-orchestrate.
---

# integrate

1. Fetch the sub-branch `ticket/<id>/<worker>`.
2. Merge it into the ticket branch. Keep the ticket branch the single integration point.
3. If it merges cleanly and the checks pass, keep it and tear down the sub-worker.
4. If it conflicts and you cannot resolve the conflict with confidence, stop and surface it to a human. Do not force a resolution; the ticket holds its current stage until a human decides.

Reuse, don't rebuild: this is ordinary git plus Paseo's existing worktree and subagent lifecycle. There is no custom integration lane to build.
