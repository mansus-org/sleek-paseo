import type { PluginClientContext } from "@getpaseo/plugin/client";
import { Board, BoardSidebarItem } from "./client/board.js";
import { NewIntent } from "./client/new-intent.js";

export default function contribute(client: PluginClientContext) {
  const cleanups = [
    client.addScreen({ id: "board", title: "Kanban", Component: Board }),
    client.addScreen({ id: "new-intent", title: "New intent", Component: NewIntent }),
    client.addSidebarHeaderItem({ id: "board", title: "Kanban", Component: BoardSidebarItem }),
  ];
  return () => {
    for (const cleanup of cleanups) void cleanup();
  };
}
