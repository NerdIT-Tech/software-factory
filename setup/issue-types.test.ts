import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fixtureConfig } from "../test/fixture-config.ts";
import { missingIssueTypes } from "./issue-types.ts";

describe("missingIssueTypes", () => {
  it("names each Issue type in the config that the repository lacks, once, in config order", () => {
    assert.deepEqual(missingIssueTypes(fixtureConfig, ["Task", "Feature"]), ["Bug", "Docs"]);
  });

  it("finds nothing missing when the repository has every Issue type", () => {
    assert.deepEqual(missingIssueTypes(fixtureConfig, ["Bug", "Docs", "Task"]), []);
  });

  it("matches names exactly, so a misspelled rule shows up", () => {
    assert.deepEqual(missingIssueTypes(fixtureConfig, ["bug", "Docs"]), ["Bug"]);
  });
});
