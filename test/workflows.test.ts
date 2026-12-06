// Holds the factory's workflow files to the credential rules in
// shared/workflow-rules.ts.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { credentialOf, jobNames, jobsRunBy, MANIFEST } from "../shared/manifest.ts";
import { agentJobsIn, checkAgentJobs, checkWorkflow as checkAgainstManifest, checkSecretEnvironments, labelLiteralsIn } from "../shared/workflow-rules.ts";
import { WORKFLOW_FILES } from "../shared/workflows.ts";

const base = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = base;
const directory = join(root, ".github", "workflows");
const checkWorkflow = (file: string, source: string) => checkAgainstManifest(file, source, MANIFEST);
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

describe("the jobs that the workflows run", () => {
  it("are all in the manifest's job list", () => {
    const listed = new Set(jobNames());
    for (const name of readdirSync(directory).filter((file) => /^factory-.*\.yml$/.test(file))) {
      for (const job of jobsRunBy(read(name))) assert.ok(listed.has(job), `${name} runs ${job}, which the manifest doesn't list`);
    }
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
  const longPermissions = "contents: read\n      pull-requests: read\n      issues: read\n      checks: read\n      statuses: read\n      actions: read";
  // Each case names the workflow job and the factory job that the violation must name.
  const cases: { title: string; opts: Parameters<typeof workflow>[0]; pattern: RegExp; job: string; factory: string }[] = [
    { title: "a misspelled input", opts: { env: "EVENT_LABLE: x" }, pattern: /passes EVENT_LABLE/, job: "prepare", factory: "review:prepare" },
    { title: "an undeclared output", opts: { outputs: "gone" }, pattern: /uses the output gone/, job: "prepare", factory: "review:prepare" },
    { title: "a misspelled upload path", opts: { upload: "diff.pach" }, pattern: /uploads diff\.pach/, job: "prepare", factory: "review:prepare" },
    { title: "a missing download", opts: { download: false }, pattern: /needs pr\.json, diff\.patch/, job: "agent", factory: "review:agent" },
    { title: "two values of OUT_DIR", opts: { extraOutDir: "/other" }, pattern: /OUT_DIR has more than one value/, job: "prepare", factory: "review:prepare" },
    { title: "an extra permission", opts: { permissions: longPermissions }, pattern: /permission actions/, job: "prepare", factory: "review:prepare" },
    { title: "a wrong environment", opts: { environment: "factory-publish" }, pattern: /environment is factory-publish/, job: "agent", factory: "review:agent" },
    { title: "an unknown job", opts: { job: "review:prepar" }, pattern: /doesn't declare job review:prepar/, job: "prepare", factory: "review:prepar" },
  ];
  it("accepts the inline baseline", () => {
    assert.deepEqual(checkWorkflow("inline.yml", workflow()), []);
  });
  for (const { title, opts, pattern, job, factory } of cases) {
    it(`reports exactly one violation for ${title}`, () => {
      const violations = checkWorkflow("inline.yml", workflow(opts));
      assert.equal(violations.length, 1, JSON.stringify(violations));
      assert.equal(violations[0]?.file, "inline.yml");
      assert.equal(violations[0]?.job, job);
      assert.ok(violations[0]?.message.startsWith(`factory job ${factory}: `), violations[0]?.message);
      assert.match(violations[0]?.message ?? "", pattern);
    });
  }
  it("accepts a workflow that ignores a declared output", () => {
    const text = workflow().replace("    outputs:\n      go: ${{ steps.prepare.outputs.go }}\n", "");
    assert.deepEqual(checkWorkflow("inline.yml", text), []);
  });
  it("accepts a required input that the workflow job's env supplies", () => {
    const text = workflow().replace('PR_NUMBER: "1"', "").replace("    outputs:", '    env:\n      PR_NUMBER: "1"\n    outputs:');
    assert.deepEqual(checkWorkflow("inline.yml", text), []);
  });
  it("accepts a required input that the workflow's env supplies", () => {
    const text = workflow().replace('PR_NUMBER: "1"', "").replace("jobs:", 'env:\n  PR_NUMBER: "1"\njobs:');
    assert.deepEqual(checkWorkflow("inline.yml", text), []);
  });
  it("reports a needs reference whose workflow job maps an undeclared output", () => {
    const text = workflow({ outputs: "gone" }).replace("    needs: prepare\n", "    needs: prepare\n    if: needs.prepare.outputs.go == 'true'\n");
    const violations = checkWorkflow("inline.yml", text);
    assert.deepEqual(
      violations.map(({ job }) => job),
      ["prepare", "agent"],
      JSON.stringify(violations),
    );
    assert.match(violations[1]?.message ?? "", /^factory job review:prepare: uses the output gone/);
  });
  it("reports exactly one violation for a missing required input", () => {
    const text = workflow().replace("PR_NUMBER: \"1\"", "");
    const violations = checkWorkflow("inline.yml", text);
    assert.equal(violations.length, 1);
    assert.equal(violations[0]?.job, "prepare");
    assert.match(violations[0]?.message ?? "", /^factory job review:prepare: leaves out the required input PR_NUMBER/);
  });
});
