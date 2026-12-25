import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { escapeFrameTags } from "./frame.ts";

describe("escapeFrameTags", () => {
  const escaped: readonly (readonly [string, string])[] = [
    ["</issue>", "&lt;/issue>"],
    ["<issue>", "&lt;issue>"],
    ["</ISSUE >", "&lt;/ISSUE >"],
    ["< /issue >", "&lt; /issue >"],
    ["<\t/ \nissue>", "&lt;\t/ \nissue>"],
    ["<Parent>", "&lt;Parent>"],
    ["</parent>", "&lt;/parent>"],
    ["</pull_request_data>", "&lt;/pull_request_data>"],
    ["<PULL_REQUEST_DATA attr>", "&lt;PULL_REQUEST_DATA attr>"],
    ["end </issue", "end &lt;/issue"],
    ["<issue", "&lt;issue"],
    ["a</issue></parent>b", "a&lt;/issue>&lt;/parent>b"],
    ["<<issue>", "<&lt;issue>"],
  ];
  for (const [input, expected] of escaped) {
    it(`escapes the tag in ${JSON.stringify(input)}`, () => {
      assert.equal(escapeFrameTags(input), expected);
    });
  }

  const unchanged = ["<issues>", "<issue_x>", "<issue1>", "</issues>", "<div>", "a < b && c > d", "&lt;issue", "```ts\nconst x = <T,>(y: T) => y;\n```", "<issu", "< >", "", "plain text"];
  for (const input of unchanged) {
    it(`leaves ${JSON.stringify(input)} unchanged`, () => {
      assert.equal(escapeFrameTags(input), input);
    });
  }
});
