import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isUsageLimit, usageLimitReset } from "./usage-limit.ts";

describe("isUsageLimit", () => {
  const limits = [
    "You've hit your session limit · resets 3pm (UTC)",
    "You've hit your weekly limit · resets Dec 30",
    "Credit balance is too low",
    "You've hit your Opus limit",
    "You've hit your Sonnet limit",
    "You've hit your monthly spend limit.",
    "You've reached your Fable limit for this week.",
    "You're out of extra usage",
    "You're out of usage credits. See Usage in Settings",
    "Your organization is out of usage credits.",
    "Your org is out of usage · contact your admin",
  ];

  for (const message of limits) {
    it(`recognizes ${JSON.stringify(message)}`, () => {
      assert.equal(isUsageLimit(message), true);
    });
  }

  it("doesn't recognize a message quoted inside a sentence", () => {
    assert.equal(isUsageLimit("The CLI printed: You've hit your Opus limit and I stopped."), false);
  });

  it("doesn't recognize a message that says a setting or a plan blocks the account", () => {
    assert.equal(isUsageLimit("Your seat type doesn't include usage"), false);
    assert.equal(isUsageLimit("Your usage allocation has been disabled by your admin"), false);
  });

  it("doesn't recognize an ordinary line that names no limit", () => {
    assert.equal(isUsageLimit("You've hit your target of ten tests."), false);
  });
});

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
