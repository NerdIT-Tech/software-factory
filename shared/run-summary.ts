// Sums up one agent run from its Claude Code session transcript: which Skills
// it invoked, how often it called each tool, how many model turns it took, and
// how many tokens it used (R-FACTORY-006).
//
// The summary is published as a workflow artifact, so it holds names and
// counts only. It never copies a tool's input or output, because a transcript
// can hold anything the agent printed, a secret included. A model writes the
// names too, so the summary repeats only names from closed lists: a built-in
// tool, or a Skill that the run granted. Any other name is replaced.

/** What one agent run did, as the workflows publish it. */
export interface RunSummary {
  readonly role: string;
  readonly name: string;
  /** The Skills that the Role contract granted. */
  readonly granted: readonly string[];
  /** The Skills that the agent invoked, in the order of first use. */
  readonly invoked: readonly string[];
  /** The number of calls to each tool, by tool name. */
  readonly tools: Readonly<Record<string, number>>;
  /** The number of model responses. */
  readonly turns: number;
  readonly tokens: TokenCounts;
  /** The completion signal that ended the run, or null when none fired. */
  readonly signal: string | null;
  /** False when the runner stopped the run before it finished, for example on a timeout. */
  readonly finished: boolean;
  /** Whether the host found the run's transcript. When it didn't, the counts are zero. */
  readonly transcript: "read" | "missing";
}

export interface TokenCounts {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheCreation: number;
}

/** What a transcript shows about the run, before the host adds what it knows. */
export type TranscriptSummary = Pick<RunSummary, "invoked" | "tools" | "turns" | "tokens">;

/** The Claude Code tools whose names the summary repeats. */
export const KNOWN_TOOLS: ReadonlySet<string> = new Set([
  "Agent", "AskUserQuestion", "Bash", "BashOutput", "Edit", "EnterPlanMode", "ExitPlanMode", "Glob", "Grep", "KillShell", "LS",
  "ListMcpResourcesTool", "Monitor", "MultiEdit", "NotebookEdit", "NotebookRead", "Read", "ReadMcpResourceTool", "Skill",
  "SlashCommand", "Task", "TaskStop", "TodoWrite", "ToolSearch", "WebFetch", "WebSearch", "Write",
]);

/** The name that stands in for a tool that isn't a known built-in tool. */
export const UNRECOGNIZED = "(unrecognized)";

/** The name that stands in for a Skill that the run didn't grant. */
export const NOT_GRANTED = "(not granted)";

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Json) : undefined;
}

function count(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/**
 * Sums up the transcript lines of one or more sessions. A line that isn't
 * JSON, or isn't an assistant message, is skipped. A response that the
 * transcript splits over several lines counts once, with its last usage.
 */
export function summarizeTranscript(lines: readonly string[], granted: readonly string[]): TranscriptSummary {
  const invoked: string[] = [];
  const tools: Record<string, number> = {};
  const usageById = new Map<string, Json>();
  let unnamed = 0;

  for (const line of lines) {
    let entry: Json | undefined;
    try {
      entry = asRecord(JSON.parse(line));
    } catch {
      continue;
    }
    if (entry?.["type"] !== "assistant" || entry["isSidechain"] === true) continue;
    const message = asRecord(entry["message"]);
    if (message === undefined) continue;

    const id = typeof message["id"] === "string" ? message["id"] : `unnamed-${unnamed++}`;
    const usage = asRecord(message["usage"]);
    usageById.set(id, usage ?? usageById.get(id) ?? {});

    const content = Array.isArray(message["content"]) ? message["content"] : [];
    for (const block of content.map(asRecord)) {
      if (block?.["type"] !== "tool_use") continue;
      const rawName = block["name"];
      const tool = typeof rawName === "string" && KNOWN_TOOLS.has(rawName) ? rawName : UNRECOGNIZED;
      tools[tool] = (tools[tool] ?? 0) + 1;
      if (tool === "Skill") {
        const rawSkill = asRecord(block["input"])?.["skill"];
        const skill = typeof rawSkill === "string" && granted.includes(rawSkill) ? rawSkill : NOT_GRANTED;
        if (!invoked.includes(skill)) invoked.push(skill);
      }
    }
  }

  let input = 0;
  let output = 0;
  let cacheRead = 0;
  let cacheCreation = 0;
  for (const usage of usageById.values()) {
    input += count(usage["input_tokens"]);
    output += count(usage["output_tokens"]);
    cacheRead += count(usage["cache_read_input_tokens"]);
    cacheCreation += count(usage["cache_creation_input_tokens"]);
  }

  return { invoked, tools, turns: usageById.size, tokens: { input, output, cacheRead, cacheCreation } };
}
