import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CheckBucket, CheckResult, FactoryHost } from "../shared/host.ts";
import { FakeHost } from "../test/fake-host.ts";
import { formatChecks, unmetChecks, waitForChecks, withCheckFindings } from "./checks.ts";
import type { Review } from "./review-output.ts";

const CONFIGURED = "ci";
const POLL = 30;

function check(varied: Partial<CheckResult> = {}): CheckResult {
  return { name: "unit", workflow: CONFIGURED, bucket: "pass", link: "https://example.test/run/1", ...varied };
}

interface ClockHost {
  readonly host: FactoryHost;
  readonly sleeps: number[];
  /** How many times the wait read the checks. */
  readonly reads: () => number;
}

/** A host whose checks depend on the seconds slept so far, and whose sleep records each duration. */
function clockHost(checksAt: (elapsed: number) => CheckResult[]): ClockHost {
  const sleeps: number[] = [];
  let reads = 0;
  const base = new FakeHost();
  const host: FactoryHost = Object.assign(Object.create(base) as FactoryHost, {
    prs: {
      ...base.prs,
      checks: async () => {
        reads += 1;
        return checksAt(sleeps.reduce((total, seconds) => total + seconds, 0));
      },
    },
    sleep: async (seconds: number) => {
      sleeps.push(seconds);
    },
  });
  return { host, sleeps, reads: () => reads };
}

const total = (sleeps: readonly number[]) => sleeps.reduce((sum, seconds) => sum + seconds, 0);

describe("waitForChecks", () => {
  it("returns at once, with no read and no sleep, when the repository configures no workflows", async () => {
    const clock = clockHost(() => [check({ bucket: "pending" })]);
    assert.deepEqual(await waitForChecks(clock.host, 1, [], 600), { results: [], timedOut: false });
    assert.equal(clock.reads(), 0);
    assert.deepEqual(clock.sleeps, []);
  });

  it("times out after sleeping the whole timeout when the workflows report no results", async () => {
    const clock = clockHost(() => []);
    assert.deepEqual(await waitForChecks(clock.host, 1, [CONFIGURED], 90), { results: [], timedOut: true });
    assert.deepEqual(clock.sleeps, [POLL, POLL, POLL]);
  });

  it("keeps polling after a pending first read and returns the passing result", async () => {
    const pending = check({ bucket: "pending" });
    const passing = check({ bucket: "pass" });
    const clock = clockHost((elapsed) => [elapsed === 0 ? pending : passing]);
    assert.deepEqual(await waitForChecks(clock.host, 1, [CONFIGURED], 600), { results: [passing], timedOut: false });
    assert.deepEqual(clock.sleeps, [POLL]);
  });

  for (const bucket of ["fail", "cancel"] as const satisfies readonly CheckBucket[]) {
    it(`returns a ${bucket} check as done, without a timeout`, async () => {
      const finished = check({ bucket });
      const clock = clockHost(() => [finished]);
      assert.deepEqual(await waitForChecks(clock.host, 1, [CONFIGURED], 600), { results: [finished], timedOut: false });
      assert.deepEqual(clock.sleeps, []);
    });
  }

  it("ignores checks from a workflow that isn't configured", async () => {
    const mine = check({ name: "mine" });
    const clock = clockHost(() => [check({ name: "other", workflow: "elsewhere", bucket: "pending" }), mine]);
    assert.deepEqual(await waitForChecks(clock.host, 1, [CONFIGURED], 600), { results: [mine], timedOut: false });
    assert.deepEqual(clock.sleeps, []);
  });

  it("reports a check that is still pending when the wait ends", async () => {
    const pending = check({ bucket: "pending" });
    const clock = clockHost(() => [pending]);
    assert.deepEqual(await waitForChecks(clock.host, 1, [CONFIGURED], 60), { results: [pending], timedOut: true });
  });

  it("is not done while one of several checks is still pending", async () => {
    const clock = clockHost((elapsed) => [check({ name: "a" }), check({ name: "b", bucket: elapsed >= POLL ? "pass" : "pending" })]);
    const summary = await waitForChecks(clock.host, 1, [CONFIGURED], 600);
    assert.equal(summary.timedOut, false);
    assert.deepEqual(clock.sleeps, [POLL]);
  });

  it("shortens the last sleep so the sleeps total a timeout that the poll step doesn't divide", async () => {
    const clock = clockHost(() => [check({ bucket: "pending" })]);
    assert.equal((await waitForChecks(clock.host, 1, [CONFIGURED], 70)).timedOut, true);
    assert.deepEqual(clock.sleeps, [POLL, POLL, 10]);
  });

  it("reads once and doesn't sleep when the timeout is zero", async () => {
    const clock = clockHost(() => [check({ bucket: "pending" })]);
    assert.equal((await waitForChecks(clock.host, 1, [CONFIGURED], 0)).timedOut, true);
    assert.equal(clock.reads(), 1);
    assert.deepEqual(clock.sleeps, []);
  });

  describe("at the timeout boundary", () => {
    const TIMEOUT = 90;
    const turnsDoneAt = (seconds: number) => (elapsed: number) => [check({ bucket: elapsed >= seconds ? "pass" : "pending" })];

    for (const [label, doneAt, timedOut] of [
      ["one second before the timeout", TIMEOUT - 1, false],
      ["exactly at the timeout", TIMEOUT, false],
      ["one second after the timeout", TIMEOUT + 1, true],
    ] as const) {
      it(`reports timedOut ${String(timedOut)} when the results turn done ${label}`, async () => {
        const clock = clockHost(turnsDoneAt(doneAt));
        assert.equal((await waitForChecks(clock.host, 1, [CONFIGURED], TIMEOUT)).timedOut, timedOut);
        assert.ok(total(clock.sleeps) <= TIMEOUT);
      });
    }

    it("reports timedOut true when the results are still pending at exactly the timeout", async () => {
      const clock = clockHost(() => [check({ bucket: "pending" })]);
      assert.equal((await waitForChecks(clock.host, 1, [CONFIGURED], TIMEOUT)).timedOut, true);
      assert.equal(total(clock.sleeps), TIMEOUT);
    });
  });
});

describe("unmetChecks", () => {
  const link = "https://example.test/run/9";

  it("gives one finding that says the check failed", () => {
    const findings = unmetChecks({ results: [check({ name: "lint", bucket: "fail", link })], timedOut: false }, [CONFIGURED]);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.body ?? "", /`lint`.* failed/);
    assert.ok(findings[0]?.body.includes(link));
    assert.equal(findings[0]?.kind, "missing");
  });

  it("gives one finding that says the check was cancelled", () => {
    const findings = unmetChecks({ results: [check({ name: "lint", bucket: "cancel", link })], timedOut: false }, [CONFIGURED]);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.body ?? "", /`lint`.* was cancelled/);
    assert.ok(findings[0]?.body.includes(link));
  });

  it("gives one finding that says the check didn't finish", () => {
    const findings = unmetChecks({ results: [check({ name: "lint", bucket: "pending", link })], timedOut: true }, [CONFIGURED]);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.body ?? "", /`lint`.* didn't finish in time/);
    assert.ok(findings[0]?.body.includes(link));
  });

  it("gives no finding for a passing or skipped check", () => {
    const results = [check({ bucket: "pass" }), check({ bucket: "skipping" })];
    assert.deepEqual(unmetChecks({ results, timedOut: false }, [CONFIGURED]), []);
  });

  it("gives the empty-results finding, naming each configured workflow, when the wait timed out with no results", () => {
    const findings = unmetChecks({ results: [], timedOut: true }, ["ci", "docs"]);
    assert.equal(findings.length, 1);
    assert.match(findings[0]?.body ?? "", /`ci`, `docs`/);
  });

  it("gives no finding for empty results when the wait didn't time out", () => {
    assert.deepEqual(unmetChecks({ results: [], timedOut: false }, [CONFIGURED]), []);
  });

  it("gives no empty-results finding when a timed-out wait has results", () => {
    const findings = unmetChecks({ results: [check({ bucket: "pending" })], timedOut: true }, [CONFIGURED]);
    assert.equal(findings.length, 1);
    assert.doesNotMatch(findings[0]?.body ?? "", /reported in time/);
  });
});

describe("withCheckFindings", () => {
  const review: Review = { summary: "Reviewed.", door: { kind: "two-way", reason: "" }, standards: [], spec: [{ kind: "missing", body: "The reviewer's finding." }], specSource: "issue #1" };

  it("puts the unmet checks before the reviewer's spec findings and keeps the rest of the review", () => {
    const merged = withCheckFindings(review, { results: [check({ bucket: "fail" })], timedOut: false }, [CONFIGURED]);
    assert.equal(merged.spec.length, 2);
    assert.match(merged.spec[0]?.body ?? "", /failed/);
    assert.deepEqual(merged.spec.slice(1), review.spec);
    assert.deepEqual({ ...merged, spec: [] }, { ...review, spec: [] });
  });

  it("returns the same spec findings when every check is met", () => {
    assert.deepEqual(withCheckFindings(review, { results: [check()], timedOut: false }, [CONFIGURED]).spec, review.spec);
  });
});

describe("formatChecks", () => {
  it("says that the repository configures no checks when it lists no workflows", () => {
    assert.match(formatChecks({ results: [], timedOut: false }, []), /configures no checks/);
  });

  it("says that no checks reported when the workflows gave no results and the wait didn't time out", () => {
    assert.equal(formatChecks({ results: [], timedOut: false }, [CONFIGURED]), "No checks reported.");
  });

  it("lists each check with its name, workflow, outcome, and link", () => {
    const text = formatChecks({ results: [check({ name: "unit", bucket: "fail", link: "https://example.test/a" }), check({ name: "lint", bucket: "pass", link: "https://example.test/b" })], timedOut: false }, [CONFIGURED]);
    assert.deepEqual(text.split("\n"), ["- unit (ci): fail https://example.test/a", "- lint (ci): pass https://example.test/b"]);
  });

  it("says that a pending check didn't finish", () => {
    assert.match(formatChecks({ results: [check({ bucket: "pending" })], timedOut: false }, [CONFIGURED]), /didn't finish/);
  });

  it("adds the timeout line after the checks when the wait timed out", () => {
    const lines = formatChecks({ results: [check({ bucket: "pending" })], timedOut: true }, [CONFIGURED]).split("\n");
    assert.equal(lines.length, 2);
    assert.match(lines[1] ?? "", /timed out/);
  });

  it("reports the timeout, not 'No checks reported', when a timed-out wait has no results", () => {
    assert.match(formatChecks({ results: [], timedOut: true }, [CONFIGURED]), /timed out/);
  });
});
