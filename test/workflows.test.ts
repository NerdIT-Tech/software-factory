// Holds the factory's workflow files to the credential rules in
// shared/workflow-rules.ts.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { credentialOf, jobNames, jobsRunBy, MANIFEST } from "../shared/manifest.ts";
import {
  agentJobsIn,
  checkAgentJobs,
  checkBaseline,
  checkStepRules,
  checkWorkflow as checkAgainstManifest,
  checkSecretEnvironments,
  labelLiteralsIn,
  ORG_ACTIONS_REPOSITORY,
  type BaselineEntry,
  type StepRule,
  type StepViolation,
} from "../shared/workflow-rules.ts";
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

describe("the ci workflow", () => {
  interface WorkflowStep {
    readonly run?: string;
    readonly uses?: string;
    readonly with?: Readonly<Record<string, unknown>>;
  }
  interface WorkflowJob {
    readonly name: string;
    readonly steps: readonly WorkflowStep[];
  }
  interface Workflow {
    readonly on: Readonly<Record<string, Readonly<Record<string, unknown>> | null>>;
    readonly permissions: unknown;
    readonly concurrency: { readonly group: string };
    readonly jobs: Readonly<Record<string, WorkflowJob>>;
  }
  const ci = parse(read("ci.yml")) as Workflow;
  const jobs = Object.values(ci.jobs);

  // The ruleset on the default branch requires these job names, so a rename leaves every pull request waiting.
  // An administrator changes the ruleset together with this list.
  const REQUIRED: Readonly<Record<string, readonly string[]>> = {
    "Typecheck and test": ["npm run lint", "npm run typecheck", "npm run dead-code", "npm run test", "npm run coverage"],
    "Mutation score": ["npm run gate:mutation"],
    "Skill pins": ["npm run gate:pins"],
  };

  it("names its jobs as the ruleset requires", () => {
    assert.deepEqual(jobs.map(({ name }) => name).sort(), Object.keys(REQUIRED).sort());
  });

  for (const [name, gates] of Object.entries(REQUIRED)) {
    it(`runs each gate of "${name}" in that job`, () => {
      const runs = jobs.find((job) => job.name === name)?.steps.map(({ run }) => run) ?? [];
      assert.deepEqual(gates.filter((gate) => !runs.includes(gate)), []);
    });
  }

  it("maps each conditional gate to the command that decides, and each gate to its own check", () => {
    const { scripts } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { scripts: Readonly<Record<string, string>> };
    assert.equal(scripts["gate:mutation"], "tsx scripts/run-gate.ts mutation");
    assert.equal(scripts["gate:pins"], "tsx scripts/run-gate.ts pins");
    assert.equal(scripts["pins"], "tsx scripts/check-pins.ts");
  });

  // A required check that never starts leaves a pull request waiting forever.
  it("runs on every pull request and on every push to main, with no path filter", () => {
    assert.ok("pull_request" in ci.on);
    assert.deepEqual(ci.on["push"], { branches: ["main"] });
    assert.deepEqual(Object.values(ci.on).flatMap((trigger) => Object.keys(trigger ?? {})).filter((key) => key.startsWith("paths")), []);
  });

  it("doesn't let a later push to main cancel the run of an earlier one", () => {
    // A push has no head_ref, so each push gets a group of its own.
    assert.equal(ci.concurrency.group, "ci-${{ github.head_ref || github.sha }}");
  });

  // GitHub counts a job that a condition skips as passing, so a wrong condition turns a gate off without a warning.
  it("has no condition, and no failure that it ignores, on a job or a step", () => {
    const parts = jobs.flatMap((job) => [job, ...job.steps]);
    assert.deepEqual(parts.filter((part) => "if" in part || "continue-on-error" in part), []);
  });

  it("checks out the parents of the merge commit in each job that runs a conditional gate", () => {
    for (const name of ["Mutation score", "Skill pins"]) {
      const checkout = jobs.find((job) => job.name === name)?.steps.find(({ uses }) => uses?.startsWith("actions/checkout@"));
      assert.equal(checkout?.with?.["fetch-depth"], 2, name);
    }
  });

  it("holds no secret, and can only read the repository", () => {
    assert.deepEqual(ci.permissions, { contents: "read" });
    assert.deepEqual(jobs.filter((job) => "permissions" in job), []);
    assert.doesNotMatch(read("ci.yml"), /secrets\b/);
  });
});

describe("the closeout workflow", () => {
  interface CloseoutWorkflow {
    readonly jobs: { readonly closeout: { readonly if: string; readonly permissions: Readonly<Record<string, string>> } };
  }
  const job = (parse(read(WORKFLOW_FILES.closeout)) as CloseoutWorkflow).jobs.closeout;

  // The shadow comparison covers every pull request from this repository (R-FACTORY-008). A fork stays excluded.
  it("runs for every closed pull request whose head is in this repository, and for no fork", () => {
    assert.equal(job.if, "${{ github.event.pull_request.head.repo.full_name == github.repository }}");
  });

  // The fake host checks no permission. GitHub answers a comment on a pull request with HTTP 403 without this one.
  it("may comment on the pull request, because the comparison records its result there", () => {
    assert.equal(MANIFEST.closeout.permissions["pull-requests"], "write");
    assert.deepEqual(job.permissions, MANIFEST.closeout.permissions);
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
      assert.equal(violations[0].job, job);
      assert.ok(violations[0].message.startsWith(`factory job ${factory}: `), violations[0].message);
      assert.match(violations[0].message, pattern);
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
    assert.match(violations[0].message, /^factory job review:prepare: leaves out the required input PR_NUMBER/);
  });
});

// R-FACTORY-003: a model runs only in an Agent step, and every other step is a
// pinned action or a one-line call into tested TypeScript.
describe("the step rules (R-FACTORY-003)", () => {
  const SHA = "3d3c42e5aac5ba805825da76410c181273ba90b1";
  const inline = (steps: string, jobExtra = ""): string => `
name: inline
on: workflow_dispatch
permissions: {}
jobs:
  build:
    runs-on: ubuntu-latest
${jobExtra}    steps:
${steps}`;
  const rules = (steps: string, jobExtra?: string) => checkStepRules("inline.yml", inline(steps, jobExtra), MANIFEST).map(({ rule }) => rule);

  it("accepts a clean workflow", () => {
    const steps = `      - name: Checkout
        uses: actions/checkout@${SHA}  # v7.0.1
      - name: Install
        run: npm ci --no-audit --no-fund
      - name: Check
        run: npm run typecheck
      - name: Gate
        run: node_modules/.bin/tsx run.ts gate
      - name: Local
        uses: ./.github/actions/setup
      - name: Release
        uses: googleapis/release-please-action@${SHA}  # v5.0.0
      - name: Agent
        env:
          CLAUDE_CODE_OAUTH_TOKEN: x
        run: node_modules/.bin/tsx run.ts spec:agent
`;
    assert.deepEqual(checkStepRules("inline.yml", inline(steps), MANIFEST), []);
  });

  it("reports a multi-line run", () => {
    assert.deepEqual(rules("      - name: Two lines\n        run: |\n          npm ci\n          npm test\n"), ["one-line-run"]);
  });

  it("reports a chained or piped command in run", () => {
    for (const run of ["npm ci && git push", "npm run x | sh", "npm ci; rm -rf x", "npm run x $(whoami)", "npm run x > out"]) {
      assert.deepEqual(rules(`      - name: Chain\n        run: ${run}\n`), ["one-line-run"], run);
    }
  });

  it("reports the model credential passed to a reusable workflow job", () => {
    const job = (extra: string) => `name: t\non: push\npermissions: {}\njobs:\n  call:\n    uses: ./.github/actions/x\n${extra}`;
    for (const extra of ["    secrets:\n      CLAUDE_CODE_OAUTH_TOKEN: x\n", "    secrets: inherit\n"]) {
      assert.deepEqual(checkStepRules("inline.yml", job(extra), MANIFEST).map(({ rule }) => rule), ["model-credential"]);
    }
  });

  it("reports a git command in run", () => {
    assert.deepEqual(rules('      - name: Branch\n        run: git checkout -b "$BRANCH"\n'), ["one-line-run"]);
  });

  it("reports the model credential in a step that isn't an Agent step", () => {
    const steps = "      - name: Leak\n        env:\n          CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}\n        run: npm run typecheck\n";
    assert.deepEqual(rules(steps), ["model-credential"]);
  });

  it("reports the model credential that a job's env passes to a step that isn't an Agent step", () => {
    const steps = "      - name: Check\n        run: npm run typecheck\n";
    assert.deepEqual(rules(steps, "    env:\n      CLAUDE_CODE_OAUTH_TOKEN: x\n"), ["model-credential"]);
  });

  it("reports an action that isn't pinned by a full commit SHA", () => {
    assert.deepEqual(rules("      - uses: actions/checkout@v4\n"), ["action-pin"]);
  });

  it("reports a pinned action that has no version comment", () => {
    assert.deepEqual(rules(`      - uses: actions/checkout@${SHA}\n`), ["action-pin"]);
  });

  it("reports an action on no tier", () => {
    assert.deepEqual(rules(`      - uses: someone/else-action@${SHA}  # v1.0.0\n`), ["action-tier"]);
  });

  it("reports a tier 2 reference with a floating branch", () => {
    assert.deepEqual(rules(`      - uses: ${ORG_ACTIONS_REPOSITORY}/actions/setup@main\n`), ["action-pin"]);
  });

  it("accepts a tier 2 reference with a component tag", () => {
    assert.deepEqual(rules(`      - uses: ${ORG_ACTIONS_REPOSITORY}/actions/setup@setup-factory-v1.2.3\n`), []);
  });

  it("checks a reusable workflow that a job calls", () => {
    const source = `
name: inline
on: workflow_dispatch
permissions: {}
jobs:
  call:
    uses: ${ORG_ACTIONS_REPOSITORY}/.github/workflows/ci.yml@main
`;
    assert.deepEqual(checkStepRules("inline.yml", source, MANIFEST).map(({ rule }) => rule), ["action-pin"]);
  });

  it("names the file, the job, the step, and the rule in each violation", () => {
    const [violation] = checkStepRules("inline.yml", inline("      - name: Branch\n        run: git checkout -b x\n"), MANIFEST);
    assert.equal(violation?.file, "inline.yml");
    assert.equal(violation.job, "build");
    assert.equal(violation.step, "Branch");
    assert.equal(violation.rule, "one-line-run");
    assert.match(violation.message, /inline\.yml.*build.*Branch.*one-line-run/);
  });

  it("identifies a step by its name, so an unrelated step that moves it doesn't change it", () => {
    const before = checkStepRules("inline.yml", inline("      - run: npm ci\n      - name: Branch\n        run: git x\n"), MANIFEST);
    const after = checkStepRules("inline.yml", inline("      - run: npm ci\n      - run: npm run test\n      - name: Branch\n        run: git x\n"), MANIFEST);
    assert.deepEqual(before.map(({ step }) => step), after.map(({ step }) => step));
  });
});

// Today's workflows break R-FACTORY-003. Each entry below is one known
// violation. A later change that fixes a step deletes its entry. The list only shrinks.
const BASELINE: BaselineEntry[] = [
  { file: "factory-address-review.yml", rule: "one-line-run", job: "agent", step: "Install dependencies" },
  { file: "factory-address-review.yml", rule: "one-line-run", job: "agent", step: "Set the commit identity" },
  { file: "factory-address-review.yml", rule: "one-line-run", job: "agent", step: "Bundle the commits" },
  { file: "factory-implement.yml", rule: "one-line-run", job: "agent", step: "Install dependencies" },
  { file: "factory-implement.yml", rule: "one-line-run", job: "agent", step: "Create the branch under the agent's identity" },
  { file: "factory-implement.yml", rule: "one-line-run", job: "agent", step: "Bundle the commits" },
  { file: "factory-pr-review.yml", rule: "one-line-run", job: "agent", step: "Install dependencies" },
  { file: "factory-spec.yml", rule: "one-line-run", job: "agent", step: "Install dependencies" },
];

describe("the step rule baseline", () => {
  const entry = (rule: StepRule, job: string, step: string): BaselineEntry => ({ file: "x.yml", rule, job, step });
  const violation = (rule: StepRule, job: string, step: string): StepViolation => ({ file: "x.yml", job, step, rule, message: "" });

  it("accepts violations that match the baseline exactly", () => {
    assert.deepEqual(checkBaseline([violation("one-line-run", "a", "Go")], [entry("one-line-run", "a", "Go")]), []);
  });

  it("reports a violation that the baseline doesn't list", () => {
    assert.equal(checkBaseline([violation("one-line-run", "a", "Go")], []).length, 1);
  });

  it("reports a baseline entry that no longer violates", () => {
    assert.equal(checkBaseline([], [entry("one-line-run", "a", "Go")]).length, 1);
  });

  it("holds exactly the violations of the real workflows", () => {
    const files = readdirSync(directory).filter((name) => /\.ya?ml$/.test(name));
    assert.deepEqual(checkBaseline(files.flatMap((name) => checkStepRules(name, read(name), MANIFEST)), BASELINE), []);
  });
});
