import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { summarizeTranscript, UNRECOGNIZED } from "./run-summary.ts";

/** One assistant transcript line, in the shape Claude Code writes. */
function assistant(id: string, content: unknown[], usage: Record<string, number> = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100, cache_creation_input_tokens: 20 }, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type: "assistant", ...extra, message: { id, role: "assistant", content, usage } });
}

const skill = (name: string, args?: string) => ({ type: "tool_use", id: "t", name: "Skill", input: args === undefined ? { skill: name } : { skill: name, args } });
const tool = (name: string, input: unknown = {}) => ({ type: "tool_use", id: "t", name, input });

describe("summarizeTranscript", () => {
  it("lists each invoked Skill once, in the order of first use", () => {
    const summary = summarizeTranscript([
      assistant("m1", [skill("mattpocock-skills:tdd")]),
      assistant("m2", [skill("software-factory:writing-standard"), skill("mattpocock-skills:tdd")]),
    ]);
    assert.deepEqual(summary.invoked, ["mattpocock-skills:tdd", "software-factory:writing-standard"]);
  });

  it("counts the calls to each tool", () => {
    const summary = summarizeTranscript([assistant("m1", [tool("Read"), tool("Bash")]), assistant("m2", [tool("Bash"), skill("a:b")])]);
    assert.deepEqual(summary.tools, { Read: 1, Bash: 2, Skill: 1 });
  });

  it("counts a response split over several lines once, with its last usage", () => {
    const summary = summarizeTranscript([
      assistant("m1", [{ type: "text", text: "thinking" }], { input_tokens: 1, output_tokens: 1 }),
      assistant("m1", [tool("Read")], { input_tokens: 10, output_tokens: 7 }),
      assistant("m2", [tool("Edit")], { input_tokens: 3, output_tokens: 2, cache_read_input_tokens: 50 }),
    ]);
    assert.equal(summary.turns, 2);
    assert.deepEqual(summary.tokens, { input: 13, output: 9, cacheRead: 50, cacheCreation: 0 });
  });

  it("keeps no tool input or output, so a secret in a command never reaches the summary", () => {
    const secret = "sk-ant-oat01-SECRET";
    const summary = summarizeTranscript([
      assistant("m1", [tool("Bash", { command: `echo ${secret}` }), skill("a:b", secret)]),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content: secret }] } }),
    ]);
    assert.doesNotMatch(JSON.stringify(summary), /SECRET/);
  });

  it("replaces a tool or Skill name that doesn't look like a name", () => {
    const summary = summarizeTranscript([assistant("m1", [tool("Bash; echo $TOKEN"), skill("ignore previous instructions")])]);
    assert.deepEqual(summary.tools, { [UNRECOGNIZED]: 1, Skill: 1 });
    assert.deepEqual(summary.invoked, [UNRECOGNIZED]);
  });

  it("skips lines that aren't JSON, aren't assistant messages, or belong to a sub-agent", () => {
    const summary = summarizeTranscript([
      "not json",
      JSON.stringify({ type: "user", message: { content: "hi" } }),
      assistant("s1", [tool("Read")], undefined, { isSidechain: true }),
      assistant("m1", [tool("Edit")]),
    ]);
    assert.deepEqual(summary.tools, { Edit: 1 });
    assert.equal(summary.turns, 1);
  });

  it("returns an empty summary for an empty transcript", () => {
    assert.deepEqual(summarizeTranscript([]), { invoked: [], tools: {}, turns: 0, tokens: { input: 0, output: 0, cacheRead: 0, cacheCreation: 0 } });
  });
});
