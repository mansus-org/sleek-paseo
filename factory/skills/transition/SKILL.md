---
name: transition
description: Move a ticket between lifecycle stages by changing its machine-readable status. Use when an orchestrator or a human advances or sends back a ticket.
---

# transition

A ticket's stage lives in the `status` front-matter of `intents/<id>.intent.md` on the ticket branch. It is the single machine-readable truth; the commit trailer mirrors it for audit.

To transition:

1. Edit `status` (and `stage`) in the intent front-matter to the new stage.
2. Commit on the ticket branch. End the message with a CONTIGUOUS trailer block — no blank line between trailers, or git parses only the last one:

   ```
   Paseo-Ticket: <id>
   Paseo-Stage: <new-stage>
   Co-Authored-By: ...
   ```

3. Push with `--force-with-lease`. The remote ref is the real lock: if the push is rejected, fetch, replay your one-line status edit on the new tip, and retry.

Legal transitions (forward and send-back):

```
intent -> design
design -> build | intent
build  -> test  | design
test   -> deploy | build
deploy -> done  | test
```

An illegal jump is not blocked but is flagged as drift on the board. Only an orchestrator or a human sets a ticket's stage — sub-workers never do.

Reuse, don't rebuild: this is plain git; Paseo already gives you a shell and git.
