import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DoorRule, DoorRuleInput, PathTiers } from "../shared/config.ts";
import type { Door } from "../shared/lifecycle.ts";
import { classifyDoor, ruleReasons, type DoorInput } from "./door.ts";

const TIERS: PathTiers = { neverEdit: [], humanReview: ["config/", "RULES.md"] };
const OPEN_PATHS = ["src/a.ts", "docs/guide.md"];
const HUMAN_PATH = "config/settings.json";

const ruleInput: DoorRuleInput = {
  base: { readFile: async () => undefined, list: async () => [] },
  head: { readFile: async () => undefined, list: async () => [] },
  paths: OPEN_PATHS,
};

/** A door input that no cause makes one-way, with the given parts changed. */
function door(varied: Partial<DoorInput> = {}): DoorInput {
  return { ruleReasons: [], paths: OPEN_PATHS, tiers: TIERS, reviewerDoor: "two-way", reviewerReason: "", wasOneWay: false, ...varied };
}

describe("ruleReasons", () => {
  it("returns no reason when there are no rules", async () => {
    assert.deepEqual(await ruleReasons([], ruleInput), []);
  });

  it("returns no reason for a rule that returns undefined", async () => {
    assert.deepEqual(await ruleReasons([() => undefined], ruleInput), []);
  });

  it("returns the reason of a rule that answers one-way, and awaits an async rule", async () => {
    const sync: DoorRule = () => ({ door: "one-way", reason: "first reason" });
    const asynchronous: DoorRule = async () => ({ door: "one-way", reason: "second reason" });
    assert.deepEqual(await ruleReasons([sync, asynchronous], ruleInput), ["first reason", "second reason"]);
  });

  it("passes the input to each rule", async () => {
    const seen: DoorRuleInput[] = [];
    await ruleReasons(
      [
        (input) => {
          seen.push(input);
          return undefined;
        },
      ],
      ruleInput,
    );
    assert.deepEqual(seen, [ruleInput]);
  });

  it("adds one reason that names the position and the message of a rule that throws an Error", async () => {
    const reasons = await ruleReasons(
      [
        () => undefined,
        () => {
          throw new Error("disk unreadable");
        },
      ],
      ruleInput,
    );
    assert.equal(reasons.length, 1);
    assert.match(reasons[0] ?? "", /door rule 2 failed \(disk unreadable\)/);
  });

  it("adds one reason that names the position and the message of a rule that throws a value that isn't an Error", async () => {
    const reasons = await ruleReasons(
      [
        () => {
          // eslint-disable-next-line @typescript-eslint/only-throw-error -- The test needs a thrown value that isn't an Error.
          throw "plain text";
        },
      ],
      ruleInput,
    );
    assert.equal(reasons.length, 1);
    assert.match(reasons[0] ?? "", /door rule 1 failed \(plain text\)/);
  });

  it("adds one reason for a rejected async rule, and keeps running the rules after it", async () => {
    const rejecting: DoorRule = async () => {
      throw new Error("timed out");
    };
    const reasons = await ruleReasons([rejecting, () => ({ door: "one-way", reason: "later reason" })], ruleInput);
    assert.equal(reasons.length, 2);
    assert.match(reasons[0] ?? "", /door rule 1 failed \(timed out\)/);
    assert.equal(reasons[1], "later reason");
  });
});

describe("classifyDoor", () => {
  it("is two-way, with no reasons, when no cause holds", () => {
    assert.deepEqual(classifyDoor(door()), { door: "two-way", reasons: [] });
  });

  it("is one-way, with the rule's reason, when a door rule gave a reason", () => {
    assert.deepEqual(classifyDoor(door({ ruleReasons: ["a rule said so"] })), { door: "one-way", reasons: ["a rule said so"] });
  });

  it("is one-way, naming the paths, when a path needs human review", () => {
    const result = classifyDoor(door({ paths: [...OPEN_PATHS, HUMAN_PATH, "RULES.md"] }));
    assert.equal(result.door, "one-way");
    assert.equal(result.reasons.length, 1);
    assert.ok(result.reasons[0]?.includes(`${HUMAN_PATH}, RULES.md`));
    assert.ok(!result.reasons[0]?.includes("src/a.ts"));
  });

  it("is one-way, with the reviewer's reason, when the reviewer judged it one-way", () => {
    const result = classifyDoor(door({ reviewerDoor: "one-way", reviewerReason: "it renames a public name" }));
    assert.equal(result.door, "one-way");
    assert.equal(result.reasons.length, 1);
    assert.ok(result.reasons[0]?.includes("it renames a public name"));
  });

  it("is one-way when an earlier review made it one-way, even when nothing else holds", () => {
    const result = classifyDoor(door({ wasOneWay: true }));
    assert.equal(result.door, "one-way");
    assert.equal(result.reasons.length, 1);
    assert.match(result.reasons[0] ?? "", /earlier review/);
  });

  it("gives one reason for each cause that holds, in order", () => {
    const result = classifyDoor(door({ ruleReasons: ["a rule said so"], paths: [HUMAN_PATH], reviewerDoor: "one-way", reviewerReason: "judged", wasOneWay: true }));
    assert.equal(result.door, "one-way");
    assert.equal(result.reasons.length, 4);
    assert.equal(result.reasons[0], "a rule said so");
    assert.ok(result.reasons[1]?.includes(HUMAN_PATH));
    assert.ok(result.reasons[2]?.includes("judged"));
    assert.match(result.reasons[3] ?? "", /earlier review/);
  });

  it("is one-way when a door rule throws", async () => {
    const throwing: DoorRule = () => {
      throw new Error("boom");
    };
    const reasons = await ruleReasons([throwing], ruleInput);
    const result = classifyDoor(door({ ruleReasons: reasons }));
    assert.equal(result.door, "one-way");
    assert.match(result.reasons[0] ?? "", /door rule 1 failed \(boom\)/);
  });
});

/** A small seeded generator (mulberry32), so a failing run reproduces from its seed. */
function generator(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

describe("classifyDoor, for generated inputs", () => {
  const SEED = 20260214;
  const RUNS = 500;
  const POOL = ["src/a.ts", "src/b.ts", "docs/guide.md", HUMAN_PATH, "config/other.json", "RULES.md", "README.md"];
  const ONE_WAY: Door = "one-way";
  const TWO_WAY: Door = "two-way";

  it(`never returns two-way when a cause holds, and returns two-way only with no reasons (seed ${SEED})`, () => {
    const next = generator(SEED);
    for (let run = 0; run < RUNS; run += 1) {
      const paths = POOL.filter(() => next() < 0.3);
      const reasons = Array.from({ length: Math.floor(next() * 3) }, (_, index) => `rule reason ${index}`);
      const input: DoorInput = { ruleReasons: reasons, paths, tiers: TIERS, reviewerDoor: next() < 0.5 ? ONE_WAY : TWO_WAY, reviewerReason: "judged", wasOneWay: next() < 0.5 };
      const humanReview = paths.some((path) => path === HUMAN_PATH || path === "config/other.json" || path === "RULES.md");
      const cause = input.wasOneWay || reasons.length > 0 || humanReview || input.reviewerDoor === ONE_WAY;
      const result = classifyDoor(input);
      const where = `seed ${SEED}, run ${run}, input ${JSON.stringify(input)}`;
      if (cause) {
        assert.equal(result.door, ONE_WAY, `a cause holds, so the door must stay one-way (${where})`);
        assert.ok(result.reasons.length > 0, `a one-way door needs a reason (${where})`);
      } else {
        assert.equal(result.door, TWO_WAY, `no cause holds (${where})`);
        assert.deepEqual(result.reasons, [], `a two-way door has no reasons (${where})`);
      }
      if (input.wasOneWay) {
        assert.equal(result.door, ONE_WAY, `an earlier one-way door must not be lowered (${where})`);
      }
    }
  });
});
