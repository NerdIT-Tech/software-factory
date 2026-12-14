// Sums up one agent run from its Claude Code session transcript: which Skills
// it invoked, how often it called each tool, how many model turns it took, and
// how many tokens it used (R-FACTORY-006).
//
// The summary is published as a workflow artifact, so it holds names and
// counts only. It never copies a tool's input or output, because a transcript
// can hold anything the agent printed, a secret included. A name that doesn't
// look like a tool or a Skill name is replaced, so model-written text can't
// pass through a name either.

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

const TOOL_NAME = /^[A-Za-z0-9_:.-]{1,100}$/;
const SKILL_NAME = /^[a-z0-9][a-z0-9-]*(?::[a-z0-9][a-z0-9-]*)?$/;

/** The text that stands in for a name that doesn't match its pattern. */
export const UNRECOGNIZED = "(unrecognized)";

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
export function summarizeTranscript(lines: readonly string[]): TranscriptSummary {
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
      const tool = typeof rawName === "string" && TOOL_NAME.test(rawName) ? rawName : UNRECOGNIZED;
      tools[tool] = (tools[tool] ?? 0) + 1;
      if (tool === "Skill") {
        const rawSkill = asRecord(block["input"])?.["skill"];
        const skill = typeof rawSkill === "string" && SKILL_NAME.test(rawSkill) ? rawSkill : UNRECOGNIZED;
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
