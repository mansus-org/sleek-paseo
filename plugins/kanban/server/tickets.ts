import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { RpcInput } from "@getpaseo/plugin";
import { type Ticket, TICKET_STAGES, type TicketStage, ticketsListRpc } from "../shared/tickets.js";

const run = promisify(execFile);
const STAGES = new Set<string>(TICKET_STAGES);
const BRANCH_GLOB = "refs/heads/ticket/*";

// Slice 1: the repo to read is configurable; defaults to the daemon's cwd.
// A later slice resolves it from the active project/workspace instead.
function repoCwd(): string {
  return process.env.PASEO_KANBAN_REPO ?? process.cwd();
}

async function git(args: string[], cwd: string): Promise<string> {
  const { stdout } = await run("git", args, { cwd, maxBuffer: 32 * 1024 * 1024 });
  return stdout;
}

interface Branch {
  sha: string;
  branch: string;
  ticketId: string;
}

function parseBranches(lsRemote: string): Branch[] {
  const out: Branch[] = [];
  for (const line of lsRemote.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [sha, ref] = trimmed.split("\t");
    if (!sha || !ref) continue;
    const branch = ref.replace(/^refs\/heads\//, "");
    const rest = branch.slice("ticket/".length);
    const idMatch = rest.match(/^(tkt_[0-9a-f]+)/i);
    const ticketId = idMatch ? idMatch[1] : rest.split(/[-/]/)[0];
    out.push({ sha, branch, ticketId });
  }
  return out;
}

// Only the leading --- ... --- block; one scalar per line is all intents use.
function parseFrontMatter(text: string): Record<string, string> {
  const match = text.match(/^---\n([\s\S]*?)\n---/);
  if (!match) return {};
  const fm: Record<string, string> = {};
  for (const line of match[1].split("\n")) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim();
    if (!key) continue;
    fm[key] = line
      .slice(idx + 1)
      .trim()
      .replace(/^["']|["']$/g, "");
  }
  return fm;
}

// A ticket branch owns one intent, but it may also carry intents merged to main
// earlier. Pick the intent whose front-matter ticket/id matches the branch, else
// the only intent file. Filenames are not assumed to match the ticket id.
async function readTicketCard(cwd: string, b: Branch): Promise<Ticket | null> {
  let tree: string;
  try {
    tree = await git(["ls-tree", "-r", "--name-only", b.sha, "--", "intents"], cwd);
  } catch {
    return null;
  }
  const intentFiles = tree
    .split("\n")
    .map((l) => l.trim())
    .filter((p) => p.endsWith(".intent.md"));
  if (intentFiles.length === 0) return null;

  const cards: Record<string, string>[] = [];
  let chosen: Record<string, string> | null = null;
  for (const path of intentFiles) {
    let text: string;
    try {
      text = await git(["show", `${b.sha}:${path}`], cwd);
    } catch {
      continue;
    }
    const fm = parseFrontMatter(text);
    cards.push(fm);
    if (fm.ticket === b.ticketId || fm.id === b.ticketId) {
      chosen = fm;
      break;
    }
  }
  if (!chosen) {
    if (cards.length === 1) chosen = cards[0];
    else return null;
  }

  const stage: TicketStage = STAGES.has(chosen.status) ? (chosen.status as TicketStage) : "intent";
  return {
    id: chosen.ticket || chosen.id || b.ticketId,
    title: chosen.title || b.ticketId,
    stage,
    branch: b.branch,
    assignee: chosen.author || undefined,
    tip: b.sha,
    stale: false,
    drift: false,
  };
}

export async function listTickets(
  _input: RpcInput<typeof ticketsListRpc>,
): Promise<{ tickets: Ticket[] }> {
  const cwd = repoCwd();
  let lsRemote: string;
  try {
    lsRemote = await git(["ls-remote", "--heads", "origin", BRANCH_GLOB], cwd);
  } catch {
    return { tickets: [] };
  }
  const tickets: Ticket[] = [];
  for (const b of parseBranches(lsRemote)) {
    const card = await readTicketCard(cwd, b);
    if (card) tickets.push(card);
  }
  return { tickets };
}
