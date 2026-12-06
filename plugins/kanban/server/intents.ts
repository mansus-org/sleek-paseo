import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import type { RpcInput } from "@getpaseo/plugin";
import type { PluginHandlerContext } from "@getpaseo/plugin/server";
import {
  intentsDraftRpc,
  intentsPublishRpc,
  intentsSaveRpc,
  intentsStartRpc,
} from "../shared/intents.js";

const run = promisify(execFile);

function repoCwd(): string {
  return process.env.PASEO_KANBAN_REPO ?? process.cwd();
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}

function newTicketId(): string {
  return `tkt_${randomBytes(3).toString("hex")}`;
}

function slugify(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "intent"
  );
}

// Seed prompt: the agent follows the repo's create-intent skill, drafts the
// intent file at the exact path we chose, and stops at the publish gate.
function seedPrompt(id: string, draftPath: string, title?: string): string {
  return [
    "You are helping a (possibly non-technical) person turn an idea into an intent.",
    "Follow the create-intent skill if present at factory/skills/create-intent/SKILL.md.",
    "Interview them a few questions at a time (who it's for, what hurts today, what success looks like, what must not change, what's out of scope).",
    `When you have enough, write the intent to ${draftPath} using factory/templates/intent.md if present, with front-matter id: ${id}, ticket: ${id}, status: intent, stage: intent.`,
    title ? `Working title: ${title}.` : "",
    "Keep editing that same file as they refine it. Do NOT commit or push — the person publishes from the UI.",
  ]
    .filter(Boolean)
    .join("\n");
}

export async function startIntent(
  input: RpcInput<typeof intentsStartRpc>,
  { paseo }: PluginHandlerContext,
): Promise<{ id: string; draftPath: string; workspaceId: string; agentId: string }> {
  // config.provider must be "provider/model" (the SDK splits on the first "/").
  // Operator-configured so the factory can point create-intent at whatever model
  // it has (pi needs one; later the model proxy, intent 0004). No safe default.
  const provider = process.env.PASEO_INTENT_PROVIDER?.trim();
  if (!provider || !provider.includes("/")) {
    throw new Error(
      'create-intent needs a model: set PASEO_INTENT_PROVIDER to "provider/model" ' +
        '(e.g. "pi/<model>") on the daemon.',
    );
  }
  const id = newTicketId();
  const draftPath = `intents/${id}.intent.md`;
  const workspace = await paseo.workspaces.create({
    source: { kind: "directory", path: repoCwd() },
  });
  try {
    const agent = await workspace.agents.create({
      config: { provider },
      prompt: seedPrompt(id, draftPath, input.title),
    });
    return { id, draftPath, workspaceId: workspace.id, agentId: agent.id };
  } catch (error) {
    // Don't leave an orphan workspace behind when the agent can't start.
    await workspace.archive().catch(() => {});
    throw error;
  }
}

export async function readDraft(
  input: RpcInput<typeof intentsDraftRpc>,
): Promise<{ exists: boolean; markdown: string }> {
  try {
    const markdown = await readFile(path.join(repoCwd(), input.draftPath), "utf8");
    return { exists: true, markdown };
  } catch {
    return { exists: false, markdown: "" };
  }
}

export async function saveDraft(
  input: RpcInput<typeof intentsSaveRpc>,
): Promise<{ saved: boolean }> {
  const target = path.join(repoCwd(), input.draftPath);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, input.markdown, "utf8");
  return { saved: true };
}

export async function publishIntent(
  input: RpcInput<typeof intentsPublishRpc>,
): Promise<{ branch: string; pushed: boolean }> {
  const cwd = repoCwd();
  const branch = `ticket/${input.id}-${slugify(input.title ?? input.id)}`;
  // Carry the (untracked) draft onto a fresh ticket branch, commit, push.
  await git(["checkout", "-b", branch], cwd);
  await git(["add", input.draftPath], cwd);
  await git(
    [
      "-c",
      "user.name=Paseo Factory",
      "-c",
      "user.email=factory@mansus.org",
      "commit",
      "-m",
      `ticket(${input.id}): ${input.title ?? "new intent"}\n\nPaseo-Ticket: ${input.id}\nPaseo-Stage: intent`,
    ],
    cwd,
  );
  let pushed = false;
  try {
    // gh configures the git credential helper from GH_TOKEN (baked in the image).
    await run("gh", ["auth", "setup-git"], { cwd }).catch(() => undefined);
    await git(["push", "-u", "origin", branch], cwd);
    pushed = true;
  } catch {
    pushed = false;
  }
  return { branch, pushed };
}
