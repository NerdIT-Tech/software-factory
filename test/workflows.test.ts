// Holds the factory's workflow files to the credential rules in
// shared/workflow-rules.ts.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { checkWorkflow, credentialOf, jobsRunBy } from "../cli.ts";
import { agentJobsIn, checkAgentJobs, checkSecretEnvironments, labelLiteralsIn } from "../shared/workflow-rules.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";

const base = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = base;
const directory = join(root, ".github", "workflows");
const read = (name: string): string => readFileSync(join(directory, name), "utf8");

function walk(path: string): string[] {
  return readdirSync(path).flatMap((entry) => {
    if (entry === "node_modules") return [];
    const child = join(path, entry);
    return statSync(child).isDirectory() ? walk(child) : [child];
  });
}

// The workflows that run an agent or mint the push token follow from the manifest's credentials.
const flowsWith = (credential: string): string[] =>
  Object.values(WORKFLOW_FILES).filter((name) => jobsRunBy(read(name)).some((job) => credentialOf(job) === credential));
const AGENT_FLOWS = flowsWith("agent");
const PUSH_FLOWS = flowsWith("push");

describe("the factory workflows", () => {
  it("find the agent and push workflows from the manifest", () => {
    assert.deepEqual([...AGENT_FLOWS].sort(), [WORKFLOW_FILES.spec, WORKFLOW_FILES.implement, WORKFLOW_FILES.review, WORKFLOW_FILES.address].sort());
    assert.deepEqual([...PUSH_FLOWS].sort(), [WORKFLOW_FILES.implement, WORKFLOW_FILES.address].sort());
  });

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

describe("the workflow check", () => {
  it("finds no violation in any factory workflow", () => {
    const files = readdirSync(directory).filter((name) => /^factory-.*\.yml$/.test(name));
    assert.ok(files.length > 0);
    assert.deepEqual(files.flatMap((name) => checkWorkflow(name, read(name))), []);
  });

  const workflow = (opts: { env?: string; permissions?: string; environment?: string; upload?: string; download?: boolean; outputs?: string; job?: string; extraOutDir?: string } = {}): string => `
name: inline
on: workflow_dispatch
permissions: {}
jobs:
  prepare:
    runs-on: ubuntu-latest
    permissions:
      ${opts.permissions ?? "contents: read\n      pull-requests: read\n      issues: read\n      checks: read\n      statuses: read"}
    outputs:
      go: \${{ steps.prepare.outputs.${opts.outputs ?? "go"} }}
    steps:
      - id: prepare
        env:
          GH_TOKEN: x
          PR_NUMBER: "1"
          FACTORY_APP_SLUG: x
          OUT_DIR: /out
          ${opts.env ?? ""}
        run: tsx run.ts ${opts.job ?? "review:prepare"}
      - run: echo
        env:
          OUT_DIR: ${opts.extraOutDir ?? "/out"}
      - uses: actions/upload-artifact@v1
        with:
          name: review-input
          path: |
            /out/pr.json
            /out/diff.patch\n            /out/${opts.upload ?? "pr.json"}
  agent:
    needs: prepare
    runs-on: ubuntu-latest
    environment: ${opts.environment ?? "factory-agent"}
    permissions:
      contents: read
    steps:
${opts.download === false ? "      - run: echo" : "      - uses: actions/download-artifact@v1\n        with:\n          name: review-input\n          path: /out"}
      - env:
          CLAUDE_CODE_OAUTH_TOKEN: x
          OUT_DIR: /out
          HEAD_DIR: /h
        run: tsx run.ts review:agent
`;
  const cases: [string, Parameters<typeof workflow>[0], RegExp][] = [
    ["a misspelled input", { env: "EVENT_LABLE: x" }, /passes EVENT_LABLE/],
    ["a missing required input", { env: "" }, /^$/],
    ["an undeclared output", { outputs: "gone" }, /uses the output gone/],
    ["a misspelled upload path", { upload: "diff.pach" }, /uploads diff\.pach/],
    ["a missing download", { download: false }, /needs pr\.json, diff\.patch/],
    ["two values of OUT_DIR", { extraOutDir: "/other" }, /OUT_DIR has more than one value/],
    ["an extra permission", { permissions: "contents: read\n      pull-requests: read\n      issues: read\n      checks: read\n      statuses: read\n      actions: read" }, /permission actions/],
    ["a wrong environment", { environment: "factory-publish" }, /environment is factory-publish/],
    ["an unknown job", { job: "review:prepar" }, /doesn't declare job review:prepar/],
  ];
  it("accepts the inline baseline", () => {
    assert.deepEqual(checkWorkflow("inline.yml", workflow()), []);
  });
  for (const [title, opts, pattern] of cases) {
    if (title === "a missing required input") continue;
    it(`reports exactly one violation for ${title}`, () => {
      const violations = checkWorkflow("inline.yml", workflow(opts));
      assert.equal(violations.length, 1, JSON.stringify(violations));
      assert.equal(violations[0]?.file, "inline.yml");
      assert.match(violations[0]?.message ?? "", pattern);
      assert.match(violations[0]?.job ?? "workflow", /^(prepare|agent|workflow)$/);
    });
  }
  it("reports exactly one violation for a missing required input", () => {
    const text = workflow().replace("PR_NUMBER: \"1\"", "");
    const violations = checkWorkflow("inline.yml", text);
    assert.equal(violations.length, 1);
    assert.equal(violations[0]?.job, "prepare");
    assert.match(violations[0]?.message ?? "", /review:prepare: leaves out the required input PR_NUMBER/);
  });
});
