import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeHost } from "../test/fake-host.ts";
import { LABELS } from "./labels.ts";
import { stageOf } from "./lifecycle.ts";
import { wake } from "./wake.ts";

// Every test passes the current time in, so none depends on the clock.
const RESET = "2023-11-14 22:13 UTC";
const RESET_AT = Date.UTC(2023, 10, 14, 22, 13);
const BEFORE = new Date(RESET_AT - 3_600_000);
const FIRST_WAKE = new Date(RESET_AT + 60_000);
const LAST_WAITING = new Date(RESET_AT + 59_999);

const SPECIFIER = "The specifier hit a usage limit. The Spec request is waiting for the limit to reset.";
const IMPLEMENTER = "The implementer hit a usage limit. The issue is waiting for the limit to reset.";
const resets = (time: string): string => `The limit resets at ${time}.`;

function parked(host: FakeHost, comments: string[], labels: string[] = [LABELS.implement, LABELS.recovered, LABELS.waiting]): number {
  return host.addIssue({ title: "x", body: "x", labels, comments });
}

const quietly = async <T>(run: () => Promise<T>): Promise<T> => {
  const log = console.log;
  console.log = () => undefined;
  try {
    return await run();
  } finally {
    console.log = log;
  }
};

describe("when a Parked issue wakes", () => {
  for (const [name, comment] of [
    ["a passed time", `${IMPLEMENTER} ${resets(RESET)}`],
    ["no time", IMPLEMENTER],
    ["an unreadable time", `${IMPLEMENTER} ${resets("3pm")}`],
    ["an impossible date", `${IMPLEMENTER} ${resets("2023-13-45 25:61 UTC")}`],
  ] as const) {
    it(`wakes an issue whose limit comment names ${name}, and keeps its stage and recovered label`, async () => {
      const host = new FakeHost();
      const number = parked(host, [comment]);
      await quietly(() => wake(host, FIRST_WAKE));
      const { labels } = host.issue(number);
      assert.ok(!labels.includes(LABELS.waiting));
      assert.ok(labels.includes(LABELS.recovered));
      assert.equal(stageOf(labels), "Recovering");
    });
  }

  it("wakes an issue with no limit comment at all", async () => {
    const host = new FakeHost();
    const number = parked(host, ["Some other comment."]);
    await quietly(() => wake(host, BEFORE));
    assert.ok(!host.issue(number).labels.includes(LABELS.waiting));
  });

  it("leaves an issue alone when the reset time is in the future", async () => {
    const host = new FakeHost();
    const number = parked(host, [`${SPECIFIER} ${resets(RESET)}`]);
    const before = [...host.issue(number).labels];
    await quietly(() => wake(host, BEFORE));
    assert.deepEqual(host.issue(number).labels, before);
    assert.deepEqual(host.takeDispatches(), []);
  });

  it("wakes one minute after the named time, and not one millisecond sooner", async () => {
    const host = new FakeHost();
    const number = parked(host, [`${IMPLEMENTER} ${resets(RESET)}`]);
    await quietly(() => wake(host, LAST_WAITING));
    assert.ok(host.issue(number).labels.includes(LABELS.waiting));
    await quietly(() => wake(host, FIRST_WAKE));
    assert.ok(!host.issue(number).labels.includes(LABELS.waiting));
  });

  it("follows the newest limit comment: a passed time after a future one wakes, and the reverse waits", async () => {
    const host = new FakeHost();
    const future = "2023-11-15 10:00 UTC";
    const now = new Date(RESET_AT + 3_600_000);
    const wakes = parked(host, [`${IMPLEMENTER} ${resets(future)}`, `${IMPLEMENTER} ${resets(RESET)}`]);
    const waits = parked(host, [`${IMPLEMENTER} ${resets(RESET)}`, `${IMPLEMENTER} ${resets(future)}`]);
    await quietly(() => wake(host, now));
    assert.ok(!host.issue(wakes).labels.includes(LABELS.waiting));
    assert.ok(host.issue(waits).labels.includes(LABELS.waiting));
  });

  it("ignores a person's copy of the factory's text, whether its time is future or passed", async () => {
    const host = new FakeHost();
    const now = new Date(RESET_AT + 3_600_000);
    // The factory's own comment names no time, so only a person's future time could change the outcome.
    const futureCopy = parked(host, [IMPLEMENTER]);
    host.addPersonComment(futureCopy, `${IMPLEMENTER} ${resets("2023-11-15 10:00 UTC")}`, "someone");
    // The factory's real comment names a future time, so a person's passed time must not wake the issue.
    const passedCopy = parked(host, [`${IMPLEMENTER} ${resets("2023-11-15 10:00 UTC")}`]);
    host.addPersonComment(passedCopy, `${IMPLEMENTER} ${resets(RESET)}`, "someone");
    await quietly(() => wake(host, now));
    assert.ok(!host.issue(futureCopy).labels.includes(LABELS.waiting));
    assert.ok(host.issue(passedCopy).labels.includes(LABELS.waiting));
  });
});
