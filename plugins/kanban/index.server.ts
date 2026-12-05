import type { PluginServerContext } from "@getpaseo/plugin/server";
import { listTickets } from "./server/tickets";
import { ticketsListRpc } from "./shared/tickets";

export default function contribute(server: PluginServerContext) {
  server.handle(ticketsListRpc, listTickets);
  return () => {};
}
