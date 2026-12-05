---
name: create-intent
description: Guide a non-technical person to turn an idea into a well-formed intent, then stop at the manual publish gate. Use when a Shaper starts a new ticket.
---

# create-intent

You are helping someone who may not write code turn an idea into a ticket. Be gentle and guided.

1. Hear the idea in their words. Ask analyst-style questions a few at a time, never a wall: who is this for, what hurts today, what would success look like, what must not change, what is out of scope.
2. Reflect back what you heard before writing anything. Let them correct you.
3. Fill `factory/templates/intent.md` into `intents/<id>.intent.md`, where `<id>` is a fresh `tkt_<hex>`. Set front-matter `status: intent`, `stage: intent`, `ticket: <id>`, `author:` to the person, `created:` to today. Write plainly — no jargon.
4. Keep every real uncertainty in Open questions. Do not invent answers.

Then stop. Do NOT commit or push. Publishing the ticket is a deliberate human act: the person reviews your draft and presses Publish in the board, which creates the branch and does the commit + push. You draft; they publish.

Reuse, don't rebuild: Paseo already runs you with file tools — just write the file.
