import type { PluginServerContext } from "@getpaseo/plugin/server";
import { publishIntent, readDraft, saveDraft, startIntent } from "./server/intents";
import { listTickets } from "./server/tickets";
import {
  intentsDraftRpc,
  intentsPublishRpc,
  intentsSaveRpc,
  intentsStartRpc,
} from "./shared/intents";
import { ticketsListRpc } from "./shared/tickets";

export default function contribute(server: PluginServerContext) {
  server.handle(ticketsListRpc, listTickets);
  server.handle(intentsStartRpc, startIntent);
  server.handle(intentsDraftRpc, readDraft);
  server.handle(intentsSaveRpc, saveDraft);
  server.handle(intentsPublishRpc, publishIntent);
  return () => {};
}
