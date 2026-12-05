---
name: design
description: Turn an accepted intent into a design artifact. Use at the design stage of a ticket.
---

# design

1. Read the ticket's `intents/<id>.intent.md` and any `mocks/<id>/`.
2. Produce `designs/<id>.design.md`: the model, the decisions with their rejected alternatives, the data and conventions, the components, areas of concern, and open questions. Be concrete, and cite real code wherever a decision reuses existing Paseo capability.
3. Flag anything that needs a human or a policy decision rather than deciding it silently.
4. The presence of `designs/<id>.design.md` evidences the Design stage. When the design is accepted, advance with the transition skill (`design -> build`).

Reuse, don't rebuild: prefer an existing Paseo capability over new code in every decision.
