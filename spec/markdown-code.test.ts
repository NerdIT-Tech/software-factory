import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { maskCode } from "./markdown-code.ts";

describe("maskCode", () => {
  it("blanks a code span and keeps every position", () => {
    const text = "a `<spec>` b";
    assert.equal(maskCode(text), "a          b");
    assert.equal(maskCode(text).length, text.length);
  });

  it("closes a span only with a run of the same length", () => {
    assert.equal(maskCode("``a ` <spec> `` </spec>"), "                </spec>");
  });

  it("blanks a fenced block, its fences included, with backticks or tildes", () => {
    assert.equal(maskCode("x\n```xml\n</spec>\n```\ny"), "x\n      \n       \n   \ny");
    assert.equal(maskCode("~~~\n<spec>\n~~~~"), "   \n      \n    ");
  });

  it("leaves an unclosed fence or backtick run as text, so it can't hide a tag", () => {
    assert.equal(maskCode("```\n</spec>\n<spec>"), "```\n</spec>\n<spec>");
    assert.equal(maskCode("a ` </spec>\n<spec> ` b"), "a ` </spec>\n<spec> ` b");
  });

  it("doesn't close a fence with a shorter or different fence", () => {
    assert.equal(maskCode("````\n```\n</spec>"), "````\n```\n</spec>");
    assert.equal(maskCode("```\n~~~\n</spec>"), "```\n~~~\n</spec>");
  });
});
