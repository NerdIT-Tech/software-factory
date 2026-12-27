import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { branchFor } from "../shared/branch.ts";
import { LABELS } from "../shared/labels.ts";
import { FakeHost } from "../test/fake-host.ts";
import { closeout } from "./jobs.ts";

describe("the closeout comment", () => {
  it("tells a person that the pull request closed without merging", async () => {
    const host = new FakeHost();
    const issue = host.addIssue({ title: "x", body: "x", labels: [LABELS.prOpen] });
    const branch = branchFor(issue);
    const pr = host.addPr({ title: "x", body: `Closes #${issue}.`, branch });
    host.pr(pr).state = "CLOSED";
    await closeout(host, { prNumber: pr, branch, merged: false });
    assert.deepEqual(host.issue(issue).comments, [`Pull request #${pr} closed without merging, so a person decides what happens next.`]);
  });
});

describe("the closeout message catalog", () => {
  const directory = dirname(fileURLToPath(import.meta.url));
  const catalog = (): string[] => Object.keys(JSON.parse(readFileSync(join(directory, "messages.json"), "utf8")) as Record<string, string>);
  /** The keys that the closeout code asks for: the string literal that starts each `closeoutMessage` call. */
  const asked = readdirSync(directory)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .flatMap((name) => [...readFileSync(join(directory, name), "utf8").matchAll(/closeoutMessage\(\s*"([^"]+)"/g)])
    .map((call) => call[1] ?? "");

  it("holds no key that the closeout code doesn't use", () => {
    assert.deepEqual(
      catalog().filter((key) => !asked.includes(key)),
      [],
    );
  });

  it("lacks no key that the closeout code asks for", () => {
    const keys = catalog();
    assert.deepEqual(
      asked.filter((key) => !keys.includes(key)),
      [],
    );
  });
});
