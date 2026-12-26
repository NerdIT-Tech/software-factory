import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { usageLimitReset } from "./usage-limit.ts";

describe("usageLimitReset", () => {
  it("returns the time of a line that starts with the message", () => {
    assert.deepEqual(usageLimitReset("working\nClaude AI usage limit reached|1700000000\n"), new Date("2023-11-14T22:13:20Z"));
  });

  it("returns the time when an error prefix or a reason tag leads the line", () => {
    assert.deepEqual(usageLimitReset("<reason>Error: usage limit reached|1700000000</reason>"), new Date("2023-11-14T22:13:20Z"));
  });

  it("returns the time of the first matching line", () => {
    assert.deepEqual(usageLimitReset("usage limit reached|1700000000\nusage limit reached|1800000000"), new Date("2023-11-14T22:13:20Z"));
  });

  it("returns undefined when the message sits inside a sentence", () => {
    assert.equal(usageLimitReset("The CLI printed Claude AI usage limit reached|1700000000 and I stopped."), undefined);
  });

  it("returns undefined when the line names no time", () => {
    assert.equal(usageLimitReset("Claude AI usage limit reached"), undefined);
    assert.equal(usageLimitReset("Claude AI usage limit reached. Resets at 5pm."), undefined);
  });
});
