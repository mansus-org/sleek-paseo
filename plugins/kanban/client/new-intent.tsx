import { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { useMutation, useQuery } from "@tanstack/react-query";
import { type PluginScreenProps, useRpc } from "@getpaseo/plugin/client";
import { AgentChat } from "@getpaseo/plugin/client/ui";
import {
  intentsDraftRpc,
  intentsPublishRpc,
  intentsSaveRpc,
  intentsStartRpc,
} from "../shared/intents.js";

// Create-intent on-ramp: a Paseo agent chat beside the live, editable intent
// draft. "Publish" creates + commits the ticket branch. Reuses Paseo's own
// AgentChat so we don't rebuild the conversation UI.
export function NewIntent({ theme, layout }: PluginScreenProps) {
  const styles = useMemo(() => makeStyles(theme, layout.compact), [theme, layout.compact]);
  const startIntent = useRpc(intentsStartRpc);
  const readDraft = useRpc(intentsDraftRpc);
  const saveDraft = useRpc(intentsSaveRpc);
  const publishIntent = useRpc(intentsPublishRpc);

  // Start one create-intent session for the lifetime of this screen.
  const session = useQuery({
    queryKey: ["kanban", "intent", "start"],
    queryFn: () => startIntent({}),
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });

  const draftPath = session.data?.draftPath;

  // Poll the draft the agent is writing; seed the editor once, then leave the
  // human's edits alone until they Reload.
  const draft = useQuery({
    queryKey: ["kanban", "intent", "draft", draftPath],
    queryFn: () => readDraft({ draftPath: draftPath! }),
    enabled: Boolean(draftPath),
    refetchInterval: 4000,
  });

  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (text === null && draft.data?.exists) setText(draft.data.markdown);
  }, [text, draft.data]);

  const save = useMutation({
    mutationFn: () => saveDraft({ draftPath: draftPath!, markdown: text ?? "" }),
  });
  const publish = useMutation({
    mutationFn: () => publishIntent({ id: session.data!.id, draftPath: session.data!.draftPath }),
  });

  const reloadFromAgent = useCallback(() => setText(draft.data?.markdown ?? ""), [draft.data]);
  const saveDraftNow = useCallback(() => {
    save.mutate();
  }, [save]);
  const publishDraft = useCallback(() => {
    publish.mutate();
  }, [publish]);

  let publishLabel = "Publish intent draft";
  if (publish.isPending) publishLabel = "Publishing…";
  else if (publish.data)
    publishLabel = `Published ${publish.data.branch}${publish.data.pushed ? " (pushed)" : " (local)"}`;

  if (session.isPending) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={theme.colors.accent} />
        <Text style={styles.muted}>Starting a create-intent session…</Text>
      </View>
    );
  }
  if (session.error) {
    return (
      <View style={styles.center}>
        <Text style={styles.error}>{session.error.message}</Text>
      </View>
    );
  }

  return (
    <View style={styles.screen}>
      <View style={styles.chat}>
        {AgentChat ? (
          <AgentChat agentId={session.data.agentId} />
        ) : (
          <Text style={styles.muted}>Update the host to embed the agent chat.</Text>
        )}
      </View>
      <View style={styles.draft}>
        <View style={styles.draftHeader}>
          <Text style={styles.title}>Intent draft · {session.data.id}</Text>
          <View style={styles.row}>
            <Pressable onPress={reloadFromAgent} style={styles.ghost}>
              <Text style={styles.ghostText}>Reload from agent</Text>
            </Pressable>
            <Pressable onPress={saveDraftNow} style={styles.ghost}>
              <Text style={styles.ghostText}>{save.isPending ? "Saving…" : "Save"}</Text>
            </Pressable>
          </View>
        </View>
        <ScrollView style={styles.editorScroll} contentContainerStyle={styles.editorContent}>
          <TextInput
            multiline
            value={text ?? ""}
            onChangeText={setText}
            placeholder="The agent writes the intent here as you talk. You can edit it directly."
            placeholderTextColor={theme.colors.foregroundMuted}
            style={styles.editor}
          />
        </ScrollView>
        <Pressable
          accessibilityRole="button"
          onPress={publishDraft}
          disabled={publish.isPending}
          style={styles.publish}
        >
          <Text style={styles.publishText}>{publishLabel}</Text>
        </Pressable>
        {publish.error ? <Text style={styles.error}>{publish.error.message}</Text> : null}
      </View>
    </View>
  );
}

function makeStyles(theme: PluginScreenProps["theme"], compact: boolean) {
  return {
    screen: {
      flex: 1,
      flexDirection: compact ? ("column" as const) : ("row" as const),
      backgroundColor: theme.colors.surface0,
    },
    chat: { flex: 1, borderRightWidth: compact ? 0 : 1, borderColor: theme.colors.border },
    draft: { flex: 1, padding: 12, gap: 8 },
    draftHeader: {
      flexDirection: "row" as const,
      justifyContent: "space-between" as const,
      alignItems: "center" as const,
    },
    row: { flexDirection: "row" as const, gap: 8 },
    title: { color: theme.colors.foreground, fontWeight: "600" as const },
    ghost: {
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: 8,
      backgroundColor: theme.colors.surface1,
    },
    ghostText: { color: theme.colors.foregroundMuted, fontSize: 12 },
    editorScroll: { flex: 1, borderRadius: 10, backgroundColor: theme.colors.surface1 },
    editorContent: { flexGrow: 1 },
    editor: {
      flex: 1,
      minHeight: 240,
      padding: 12,
      color: theme.colors.foreground,
      fontFamily: "monospace",
      fontSize: 13,
      textAlignVertical: "top" as const,
    },
    publish: { padding: 14, borderRadius: 10, backgroundColor: theme.colors.accent },
    publishText: { color: theme.colors.accentForeground, textAlign: "center" as const },
    center: { flex: 1, alignItems: "center" as const, justifyContent: "center" as const, gap: 10 },
    muted: { color: theme.colors.foregroundMuted },
    error: { color: theme.colors.statusDanger },
  };
}
