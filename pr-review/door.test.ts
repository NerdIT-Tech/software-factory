import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { DoorRule, DoorRuleInput, PathTiers } from "../shared/config.ts";
import type { Door } from "../shared/lifecycle.ts";
import { classifyDoor, ruleReasons, type DoorInput } from "./door.ts";
import { forAll } from "../test/generate.ts";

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

describe("classifyDoor, for generated inputs", () => {
  const SEED = 20260214;
  const POOL = ["src/a.ts", "src/b.ts", "docs/guide.md", HUMAN_PATH, "config/other.json", "RULES.md", "README.md"];
  const HUMAN_PATHS = [HUMAN_PATH, "config/other.json", "RULES.md"];

  it("never returns two-way when a cause holds, and returns two-way only with no reasons", () => {
    forAll(
      SEED,
      (random): DoorInput => ({
        paths: POOL.filter(() => random.integer(0, 9) < 3),
        ruleReasons: Array.from({ length: random.integer(0, 2) }, (_, index) => `rule reason ${index}`),
        tiers: TIERS,
        reviewerDoor: random.pick<Door>(["one-way", "two-way"]),
        reviewerReason: "judged",
        wasOneWay: random.pick([true, false]),
      }),
      (input) => {
        const humanReview = input.paths.some((path) => HUMAN_PATHS.includes(path));
        const cause = input.wasOneWay || input.ruleReasons.length > 0 || humanReview || input.reviewerDoor === "one-way";
        const result = classifyDoor(input);
        if (cause) {
          assert.equal(result.door, "one-way", "a cause holds, so the door must stay one-way");
          assert.ok(result.reasons.length > 0, "a one-way door needs a reason");
        } else {
          assert.equal(result.door, "two-way", "no cause holds");
          assert.deepEqual(result.reasons, [], "a two-way door has no reasons");
        }
      },
    );
  });
});
