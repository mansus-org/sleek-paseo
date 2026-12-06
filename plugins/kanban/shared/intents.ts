import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

// Create-intent on-ramp (slice 2): a human + a Paseo agent collaborate to draft
// an intent, then a human publish gate creates + commits the ticket branch.
// See designs/0003-file-based-kanban.design.md §8.

export const intentsStartRpc = defineRpc({
  name: "intents.start",
  input: z.object({ title: z.string().optional() }),
  output: z.object({
    id: z.string(),
    draftPath: z.string(),
    workspaceId: z.string(),
    agentId: z.string(),
  }),
});

export const intentsDraftRpc = defineRpc({
  name: "intents.draft",
  input: z.object({ draftPath: z.string() }),
  output: z.object({ exists: z.boolean(), markdown: z.string() }),
});

export const intentsSaveRpc = defineRpc({
  name: "intents.save",
  input: z.object({ draftPath: z.string(), markdown: z.string() }),
  output: z.object({ saved: z.boolean() }),
});

export const intentsPublishRpc = defineRpc({
  name: "intents.publish",
  input: z.object({
    id: z.string(),
    draftPath: z.string(),
    title: z.string().optional(),
  }),
  output: z.object({ branch: z.string(), pushed: z.boolean() }),
});
