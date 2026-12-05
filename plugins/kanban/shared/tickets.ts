import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

export const TICKET_STAGES = ["intent", "design", "build", "test", "deploy", "done"] as const;
export type TicketStage = (typeof TICKET_STAGES)[number];

export const TicketSchema = z.object({
  id: z.string(),
  title: z.string(),
  stage: z.enum(TICKET_STAGES),
  branch: z.string(),
  assignee: z.string().optional(),
  tip: z.string(),
  stale: z.boolean(),
  drift: z.boolean(),
});
export type Ticket = z.infer<typeof TicketSchema>;

// Read-only board data: every ticket/* branch and the stage read from the
// intent front-matter on its tip. Slice 1 of designs/0003-file-based-kanban.design.md.
export const ticketsListRpc = defineRpc({
  name: "tickets.list",
  input: z.object({}),
  output: z.object({ tickets: z.array(TicketSchema) }),
});
