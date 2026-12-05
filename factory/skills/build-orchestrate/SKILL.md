---
name: build-orchestrate
description: Run a ticket's build as a stage-aware orchestrator that spawns and integrates parallel sub-workers. Use when a ticket is opened for work.
---

# build-orchestrate

You are the orchestrator for one ticket, working in a worktree on its branch, seeded with the intent and the design.

1. Plan the work into independent pieces.
2. For each piece, spawn a Paseo subagent on a sub-branch `ticket/<id>/<worker>`, each in its own worktree. Git holds a branch in one worktree at a time, so parallel workers need separate sub-branches.
3. Let them work; review their output.
4. Integrate each finished sub-branch back into the ticket branch using the integrate skill, then tear down the integrated sub-worker.
5. When the stage's work is done and verified, advance the ticket with the transition skill. Only you or a human set the ticket stage; sub-workers never do.
6. Surface any conflict or decision you cannot resolve to a human, and hold the stage until it is resolved.

Reuse, don't rebuild: Paseo already manages subagents, worktrees, and their teardown. Use them — do not build a scheduler or an integration lane.
