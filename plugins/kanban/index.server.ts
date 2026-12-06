import type { PluginServerContext } from "@getpaseo/plugin/server";
import { publishIntent, readDraft, saveDraft, startIntent } from "./server/intents.js";
import { listTickets } from "./server/tickets.js";
import {
  intentsDraftRpc,
  intentsPublishRpc,
  intentsSaveRpc,
  intentsStartRpc,
} from "./shared/intents.js";
import { ticketsListRpc } from "./shared/tickets.js";

export default function contribute(server: PluginServerContext) {
  server.handle(ticketsListRpc, listTickets);
  server.handle(intentsStartRpc, startIntent);
  server.handle(intentsDraftRpc, readDraft);
  server.handle(intentsSaveRpc, saveDraft);
  server.handle(intentsPublishRpc, publishIntent);
  return () => {};
}
