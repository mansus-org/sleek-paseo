import { useCallback, useMemo } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import {
  type PluginScreenProps,
  type PluginSidebarItemProps,
  useRpc,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { type Ticket, TICKET_STAGES, type TicketStage, ticketsListRpc } from "../shared/tickets.js";

const STAGE_LABEL: Record<TicketStage, string> = {
  intent: "Intent",
  design: "Design",
  build: "Build",
  test: "Test",
  deploy: "Deploy",
  done: "Done",
};

export function BoardSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  const openBoard = useCallback(() => openScreen({ screenId: "board" }), [openScreen]);
  return (
    <SidebarRow
      icon="KanbanSquare"
      active={currentScreen?.screenId === "board"}
      onPress={openBoard}
    />
  );
}

export function Board({ theme, layout, openScreen }: PluginScreenProps) {
  const listTickets = useRpc(ticketsListRpc);
  const { data, error, isPending, isFetching, refetch } = useQuery({
    queryKey: ["kanban", "tickets"],
    queryFn: () => listTickets({}),
  });
  const styles = useMemo(() => makeStyles(theme, layout.compact), [theme, layout.compact]);

  const columns = useMemo(() => {
    const tickets: Ticket[] = data?.tickets ?? [];
    return TICKET_STAGES.map((stage) => ({
      stage,
      cards: tickets.filter((t) => t.stage === stage),
    }));
  }, [data]);

  const openNewIntent = useCallback(() => openScreen({ screenId: "new-intent" }), [openScreen]);
  const refreshTickets = useCallback(() => {
    void refetch();
  }, [refetch]);

  let body;
  if (isPending) {
    body = <ActivityIndicator color={theme.colors.accent} />;
  } else if (error) {
    body = <Text style={styles.error}>{error.message}</Text>;
  } else {
    body = (
      <ScrollView horizontal contentContainerStyle={styles.board}>
        {columns.map(({ stage, cards }) => (
          <View key={stage} style={styles.column}>
            <Text style={styles.columnTitle}>
              {STAGE_LABEL[stage]} · {cards.length}
            </Text>
            {cards.map((ticket) => (
              <View key={ticket.branch} style={styles.card}>
                <Text style={styles.cardTitle} numberOfLines={2}>
                  {ticket.title}
                </Text>
                <Text style={styles.cardMeta} numberOfLines={1}>
                  {ticket.id}
                  {ticket.assignee ? ` · ${ticket.assignee}` : ""}
                </Text>
                {(ticket.stale || ticket.drift) && (
                  <Text style={styles.cardBadge}>
                    {[ticket.stale ? "stale" : null, ticket.drift ? "drift" : null]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                )}
              </View>
            ))}
            {cards.length === 0 ? <Text style={styles.empty}>—</Text> : null}
          </View>
        ))}
      </ScrollView>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.title}>Kanban</Text>
        <View style={styles.headerActions}>
          <Pressable accessibilityRole="button" onPress={openNewIntent} style={styles.newIntent}>
            <Text style={styles.newIntentText}>+ New intent</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={refreshTickets} style={styles.refresh}>
            <Text style={styles.refreshText}>{isFetching ? "Refreshing…" : "Refresh"}</Text>
          </Pressable>
        </View>
      </View>

      {body}
    </View>
  );
}

function makeStyles(theme: PluginScreenProps["theme"], compact: boolean) {
  const pad = compact ? 12 : 20;
  return {
    screen: { flex: 1, padding: pad, gap: 12, backgroundColor: theme.colors.surface0 },
    header: {
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
    },
    headerActions: { flexDirection: "row" as const, gap: 8, alignItems: "center" as const },
    title: {
      color: theme.colors.foreground,
      fontSize: compact ? 18 : 22,
      fontWeight: "600" as const,
    },
    newIntent: {
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: theme.colors.accent,
    },
    newIntentText: { color: theme.colors.accentForeground, fontWeight: "600" as const },
    refresh: {
      paddingVertical: 6,
      paddingHorizontal: 12,
      borderRadius: 8,
      backgroundColor: theme.colors.surface1,
    },
    refreshText: { color: theme.colors.foregroundMuted },
    error: { color: theme.colors.statusDanger },
    board: { gap: 12, paddingBottom: 12 },
    column: { width: compact ? 220 : 280, gap: 8 },
    columnTitle: {
      color: theme.colors.foregroundMuted,
      fontSize: 13,
      fontWeight: "600" as const,
      textTransform: "uppercase" as const,
    },
    card: { padding: 12, borderRadius: 10, gap: 4, backgroundColor: theme.colors.surface1 },
    cardTitle: { color: theme.colors.foreground, fontSize: 14 },
    cardMeta: { color: theme.colors.foregroundMuted, fontSize: 12 },
    cardBadge: { color: theme.colors.statusDanger, fontSize: 11 },
    empty: { color: theme.colors.foregroundMuted, fontSize: 12 },
  };
}
