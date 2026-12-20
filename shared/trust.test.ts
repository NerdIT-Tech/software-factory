// Tests the Rung function through its public interface: a config and a Slice in, a Rung out.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureConfig } from "../test/fixture-config.ts";
import type { RepoConfig } from "./config.ts";
import { rungOf, type Slice, type TrustEntry } from "./trust.ts";

const thresholds = { matchesToRung3: 20, matchesToRung4: 50, maxAgeDays: 90, postMergeWindowDays: 14 };
const twoWayMerge: Slice = { decision: "merge-approval", door: "two-way", tier: "humanReview" };
const entry = (slice: Slice, rung: TrustEntry["rung"]): TrustEntry => ({ ...slice, rung, thresholds });
const withTrust = (trust: readonly TrustEntry[]): RepoConfig => ({ ...fixtureConfig, trust });

describe("rungOf", () => {
  it("returns Rung 1 for a config with no trust field", () => {
    assert.equal(rungOf(fixtureConfig, twoWayMerge), 1);
  });

  it("returns Rung 1 for a Slice that has no entry", () => {
    const config = withTrust([entry({ ...twoWayMerge, tier: "neverEdit" }, 3)]);
    assert.equal(rungOf(config, twoWayMerge), 1);
  });

  it("returns the Rung of the Slice's entry", () => {
    assert.equal(rungOf(withTrust([entry(twoWayMerge, 3)]), twoWayMerge), 3);
  });

  it("never returns a Rung above the Slice's ceiling", () => {
    const oneWay: Slice = { ...twoWayMerge, door: "one-way" };
    assert.equal(rungOf(withTrust([entry(oneWay, 3)]), oneWay), 1);
  });

  it("fails closed for a Door that is not exactly two-way", () => {
    const typo = { ...twoWayMerge, door: "oneway" } as unknown as Slice;
    assert.equal(rungOf(withTrust([entry(typo, 4)]), typo), 1);
  });
});
