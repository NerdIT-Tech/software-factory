// Holds the factory's workflow files to the credential rules in
// shared/workflow-rules.ts.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { agentJobsIn, checkAgentJobs, checkSecretEnvironments, labelLiteralsIn } from "../shared/workflow-rules.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";

const base = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(base, "..");
const directory = join(root, ".github", "workflows");
const read = (name: string): string => readFileSync(join(directory, name), "utf8");

function walk(path: string): string[] {
  return readdirSync(path).flatMap((entry) => {
    if (entry === "node_modules") return [];
    const child = join(path, entry);
    return statSync(child).isDirectory() ? walk(child) : [child];
  });
}

const AGENT_FLOWS = [WORKFLOW_FILES.spec, WORKFLOW_FILES.implement, WORKFLOW_FILES.review, WORKFLOW_FILES.address];
const PUSH_FLOWS: readonly string[] = [WORKFLOW_FILES.implement, WORKFLOW_FILES.address];

describe("the factory workflows", () => {
  it("keep every agent job in the repository to one secret and no write permission", () => {
    const files = readdirSync(directory).filter((name) => /\.ya?ml$/.test(name));
    assert.deepEqual(files.flatMap((name) => checkAgentJobs(name, read(name))), []);
  });

  it("read every secret through an environment", () => {
    assert.deepEqual(Object.values(WORKFLOW_FILES).flatMap((name) => checkSecretEnvironments(name, read(name))), []);
  });

  it("run each role's agent in exactly one job, named agent", () => {
    for (const name of AGENT_FLOWS) {
      assert.deepEqual(agentJobsIn(read(name)), ["agent"], name);
    }
    assert.deepEqual(agentJobsIn(read(WORKFLOW_FILES.closeout)), [], WORKFLOW_FILES.closeout);
  });

  it("put the agent token and the push key in different environments", () => {
    for (const name of AGENT_FLOWS) {
      assert.match(read(name), /\n {2}agent:[\s\S]*?environment: factory-agent/, name);
    }
    for (const name of PUSH_FLOWS) {
      assert.match(read(name), /\n {2}publish:[\s\S]*?environment: factory-publish/, name);
    }
  });

  it("let only the implement and address flows mint the push token", () => {
    for (const name of Object.values(WORKFLOW_FILES)) {
      assert.equal(read(name).includes("create-github-app-token"), PUSH_FLOWS.includes(name), name);
    }
  });
});

describe("label spelling", () => {
  it("appears only in labels.ts, tests, and docs", () => {
    const files = [...walk(base), ...Object.values(WORKFLOW_FILES).map((name) => join(directory, name))].filter(
      (path) => !/(^|\/)labels\.ts$/.test(path) && !/\.test\.ts$/.test(path) && !/\.md$/.test(path),
    );
    const offenders = files.flatMap((path) => labelLiteralsIn(readFileSync(path, "utf8")).map((label) => `${relative(root, path)}: ${label}`));
    assert.deepEqual(offenders, []);
  });
});
