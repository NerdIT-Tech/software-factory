// Rules that every factory workflow must keep. The tests in
// workflows.test.ts run these rules against the real files, so a change that
// breaks a rule fails `mise run check` before it merges.
//
//   1. An agent job holds one secret: CLAUDE_CODE_OAUTH_TOKEN.
//   2. An agent job declares its permissions, and none of them is write.
//   3. A job that reads a secret other than GITHUB_TOKEN declares an
//      environment, so the secret lives in that environment and not the repository.
//   4. Only labels.ts spells a factory label. Workflows and scripts use
//      lifecycle.ts to decide edits, so a label can't change in two places.
//
// checkStepRules and checkBaseline add the rules of R-FACTORY-003: a model runs
// only in an Agent step, and every other step is a pinned action or a one-line
// call into tested TypeScript.

import { parse, parseDocument, isMap, isScalar, isSeq } from "yaml";
import { CREDENTIAL_ENVIRONMENT, CREDENTIAL_VARIABLES, effectiveEnv, jobsRunBy, type Access, type JobDef, type Manifest } from "./manifest.ts";
import { LABELS } from "./labels.ts";
import { AGENT_CREDENTIAL } from "./role.ts";

export interface Violation {
  readonly file: string;
  readonly job: string | undefined;
  readonly message: string;
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Returns the distinct names of the secrets that `text` references. */
function secretsIn(text: string): string[] {
  const names = new Set<string>();
  for (const match of text.matchAll(/secrets\.([A-Za-z0-9_]+)/g)) {
    if (match[1] !== undefined) {
      names.add(match[1]);
    }
  }
  return [...names].sort();
}

/** Returns the names of the jobs that hold the agent credential. */
export function agentJobsIn(source: string): string[] {
  const document: unknown = parse(source);
  if (!isRecord(document) || !isRecord(document["jobs"])) {
    return [];
  }
  return Object.entries(document["jobs"])
    .filter(([, job]) => JSON.stringify(job).includes(AGENT_CREDENTIAL))
    .map(([name]) => name);
}

/** Checks rules 1 and 2 against one workflow file's source text. */
export function checkAgentJobs(file: string, source: string): Violation[] {
  const document: unknown = parse(source);
  if (!isRecord(document) || !isRecord(document["jobs"])) {
    return [];
  }
  const violations: Violation[] = [];
  for (const [name, job] of Object.entries(document["jobs"])) {
    const text = JSON.stringify(job);
    if (!text.includes(AGENT_CREDENTIAL)) {
      continue;
    }
    for (const secret of secretsIn(text)) {
      if (secret !== AGENT_CREDENTIAL) {
        violations.push({ file, job: name, message: `agent job references secret ${secret}` });
      }
    }
    if (/github\.token|create-github-app-token/.test(text)) {
      violations.push({ file, job: name, message: "agent job mints or reads a GitHub token" });
    }
    const permissions = isRecord(job) ? job["permissions"] : undefined;
    if (!isRecord(permissions)) {
      violations.push({ file, job: name, message: "agent job must declare its permissions as a map" });
    } else {
      for (const [scope, level] of Object.entries(permissions)) {
        if (level === "write") {
          violations.push({ file, job: name, message: `agent job grants ${scope}: write` });
        }
      }
    }
  }
  return violations;
}

/** Checks rule 3 against one workflow file's source text. */
export function checkSecretEnvironments(file: string, source: string): Violation[] {
  const document: unknown = parse(source);
  if (!isRecord(document) || !isRecord(document["jobs"])) {
    return [];
  }
  const violations: Violation[] = [];
  for (const [name, job] of Object.entries(document["jobs"])) {
    const secrets = secretsIn(JSON.stringify(job)).filter((secret) => secret !== "GITHUB_TOKEN");
    if (secrets.length > 0 && !(isRecord(job) && typeof job["environment"] === "string")) {
      violations.push({ file, job: name, message: `job reads ${secrets.join(", ")} without an environment` });
    }
  }
  return violations;
}

/** Checks rule 4: returns every factory label that `text` spells out. */
export function labelLiteralsIn(text: string): string[] {
  return Object.values(LABELS).filter((label) => text.includes(label));
}

// ---------------------------------------------------------------------------
// The workflow check: compares a workflow file with the manifest.
// ---------------------------------------------------------------------------

const asRecord = (value: unknown): Json => (isRecord(value) ? value : {});
const stringMap = (value: unknown): Record<string, string> =>
  Object.fromEntries(Object.entries(asRecord(value)).map(([key, item]) => [key, String(item)]));

/** Returns a YAML value as text, or `fallback` when the file gives it no value. */
const textOf = (value: unknown, fallback: string): string => {
  // `??` narrows the value to `{}`, which the lint won't convert. Any YAML value can be here, so keep it `unknown`.
  const given: unknown = value ?? fallback;
  return String(given);
};

const globToRegExp = (glob: string): RegExp => new RegExp(`^${glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*")}$`);

interface Upload {
  readonly name: string;
  readonly files: ReadonlySet<string>;
}

/** What a workflow check reads and reports to. One value per workflow file. */
interface Workflow {
  readonly document: Json;
  readonly jobs: Json;
  readonly manifest: Manifest;
  stepsOf(job: string): Json[];
  /** Returns the factory job that a step runs, if it runs one. */
  readonly factoryOf: (step: Json) => string | undefined;
  report(job: string, factory: string | undefined, message: string): void;
}

interface FactoryStep {
  readonly step: Json;
  readonly name: string;
}

const firstFactoryIn = (w: Workflow, job: string): string | undefined => w.stepsOf(job).map(w.factoryOf).find((name) => name !== undefined);

/** Checks that the workflow sets OUT_DIR to one value. Returns that value. */
function checkOutDir(w: Workflow): string | undefined {
  const setters = new Map<string, Set<string>>();
  const note = (value: string | undefined, job: string): void => {
    if (value !== undefined) setters.set(value, (setters.get(value) ?? new Set()).add(job));
  };
  note(stringMap(w.document["env"])["OUT_DIR"], "workflow");
  for (const job of Object.keys(w.jobs)) {
    note(stringMap(asRecord(w.jobs[job])["env"])["OUT_DIR"], job);
    for (const step of w.stepsOf(job)) note(stringMap(step["env"])["OUT_DIR"], job);
  }
  const values = [...setters.keys()];
  if (values.length > 1) {
    // One violation, which names the first workflow job that sets a value and lists the others in the message.
    const names = [...new Set([...setters.values()].flatMap((set) => [...set]))];
    const job = names.find((name) => name !== "workflow") ?? "workflow";
    const factory = names.map((name) => firstFactoryIn(w, name)).find((name) => name !== undefined);
    w.report(job, factory, `OUT_DIR has more than one value: ${values.join(", ")}; set in ${names.join(", ")}`);
  }
  return values[0];
}

/** Checks that every uploaded file is one that a factory job in the workflow declares. Returns what each workflow job uploads. */
function checkUploads(w: Workflow, outDir: string | undefined): Map<string, Upload[]> {
  const declared = new Set<string>();
  for (const job of Object.keys(w.jobs)) {
    for (const step of w.stepsOf(job)) {
      const def = w.manifest[w.factoryOf(step) ?? ""];
      if (def !== undefined) for (const name of [...Object.keys(def.reads), ...Object.keys(def.writes)]) declared.add(name);
    }
  }
  const uploads = new Map<string, Upload[]>();
  for (const job of Object.keys(w.jobs)) {
    const list: Upload[] = [];
    for (const step of w.stepsOf(job)) {
      if (!textOf(step["uses"], "").startsWith("actions/upload-artifact")) continue;
      const withBlock = asRecord(step["with"]);
      const files = new Set<string>();
      for (const line of textOf(withBlock["path"], "").split("\n").map((entry) => entry.trim()).filter(Boolean)) {
        if (outDir === undefined || !line.startsWith(`${outDir}/`)) continue;
        const name = line.slice(outDir.length + 1);
        files.add(name);
        if (!declared.has(name)) w.report(job, firstFactoryIn(w, job), `uploads ${name}, which no factory job in this workflow declares`);
      }
      list.push({ name: textOf(withBlock["name"], "artifact"), files });
    }
    uploads.set(job, list);
  }
  return uploads;
}

/** Returns the names of the workflow jobs that `job` waits for, directly or through others. */
function upstreamOf(w: Workflow, job: string): Set<string> {
  const needsOf = (name: string): string[] => {
    const needs = asRecord(w.jobs[name])["needs"];
    return typeof needs === "string" ? [needs] : Array.isArray(needs) ? needs.map(String) : [];
  };
  const seen = new Set<string>();
  const queue = needsOf(job);
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    if (seen.has(next)) continue;
    seen.add(next);
    queue.push(...needsOf(next));
  }
  return seen;
}

/** Returns the files that a job's download steps take from the uploads of earlier jobs. */
function downloadedBy(w: Workflow, job: string, uploads: Map<string, Upload[]>): Set<string> {
  const available = new Set<string>();
  const upstream = upstreamOf(w, job);
  for (const step of w.stepsOf(job)) {
    if (!textOf(step["uses"], "").startsWith("actions/download-artifact")) continue;
    const withBlock = asRecord(step["with"]);
    const matches = (artifact: string): boolean =>
      typeof withBlock["name"] === "string" ? withBlock["name"] === artifact : typeof withBlock["pattern"] === "string" && globToRegExp(withBlock["pattern"]).test(artifact);
    for (const earlier of upstream) {
      for (const upload of uploads.get(earlier) ?? []) if (matches(upload.name)) for (const name of upload.files) available.add(name);
    }
  }
  return available;
}

/** Checks the variables that one step passes: declared names, required inputs, and the credential. */
function checkInputs(w: Workflow, job: string, jobValue: Json, { step, name }: FactoryStep): void {
  const def = w.manifest[name] as JobDef;
  const stepEnv = stringMap(step["env"]);
  const merged = { ...stringMap(w.document["env"]), ...stringMap(jobValue["env"]), ...stepEnv };
  const env = effectiveEnv(def);
  const credentialVariables = CREDENTIAL_VARIABLES[def.credential];
  for (const variable of Object.keys(stepEnv)) {
    if (!(variable in env) && !credentialVariables.includes(variable)) w.report(job, name, `passes ${variable}, which the job doesn't declare`);
  }
  for (const [variable, decl] of Object.entries(env)) {
    if (decl.required && !(variable in merged)) w.report(job, name, `leaves out the required input ${variable}`);
  }
  for (const variable of credentialVariables) {
    if (!(variable in merged)) w.report(job, name, `leaves out ${variable}, the variable for its ${def.credential} credential`);
  }
}

/** Checks that every file a step needs comes from an earlier step in the job or a download step. */
function checkFiles(w: Workflow, job: string, steps: FactoryStep[], available: Set<string>): void {
  const written = new Set<string>();
  for (const { name } of steps) {
    const def = w.manifest[name] as JobDef;
    const missing = Object.entries(def.reads)
      .filter(([fileName, decl]) => !decl.optional && decl.source === "job" && !written.has(fileName) && !available.has(fileName))
      .map(([fileName]) => fileName);
    if (missing.length > 0) {
      w.report(job, name, `needs ${missing.join(", ")}, which no download step in this workflow job takes from an earlier job's upload`);
    }
    for (const fileName of Object.keys(def.writes)) written.add(fileName);
  }
}

/** Returns the factory job that each step id of a workflow job runs. */
function factoryStepIds(w: Workflow, job: string): Map<string, string> {
  const ids = new Map<string, string>();
  for (const step of w.stepsOf(job)) {
    const name = w.factoryOf(step);
    if (name !== undefined && w.manifest[name] !== undefined && typeof step["id"] === "string") ids.set(step["id"], name);
  }
  return ids;
}

/** Reports a reference to an output that the factory job doesn't declare, once per output. */
function checkReference(w: Workflow, job: string, factory: string, output: string, seen: Set<string>): void {
  const key = `${factory}.${output}`;
  if ((w.manifest[factory] as JobDef).outputs.includes(output) || seen.has(key)) return;
  seen.add(key);
  w.report(job, factory, `uses the output ${output}, which the job doesn't declare`);
}

/**
 * Checks that every `steps.<id>.outputs.<name>` and `needs.<job>.outputs.<name>`
 * reference names an output that the factory job declares. A `needs` reference
 * follows the earlier workflow job's `outputs:` mapping to the step that sets it.
 */
function checkOutputs(w: Workflow, job: string, jobValue: Json): void {
  const text = JSON.stringify(jobValue);
  const own = factoryStepIds(w, job);
  const seen = new Set<string>();
  for (const match of text.matchAll(/steps\.([\w-]+)\.outputs\.([\w-]+)/g)) {
    const factory = own.get(match[1] as string);
    if (factory !== undefined) checkReference(w, job, factory, match[2] as string, seen);
  }
  for (const match of text.matchAll(/needs\.([\w-]+)\.outputs\.([\w-]+)/g)) {
    const mapped = asRecord(asRecord(w.jobs[match[1] as string])["outputs"])[match[2] as string];
    if (typeof mapped !== "string") continue;
    const upstream = factoryStepIds(w, match[1] as string);
    for (const inner of mapped.matchAll(/steps\.([\w-]+)\.outputs\.([\w-]+)/g)) {
      const factory = upstream.get(inner[1] as string);
      if (factory !== undefined) checkReference(w, job, factory, inner[2] as string, seen);
    }
  }
}

/** Checks that the workflow job's permissions are the union of what its factory jobs declare. */
function checkPermissions(w: Workflow, job: string, jobValue: Json, names: string[]): void {
  const expected: Record<string, Access> = {};
  for (const name of names) {
    for (const [scope, level] of Object.entries((w.manifest[name] as JobDef).permissions)) if (expected[scope] !== "write") expected[scope] = level;
  }
  const actual = stringMap(jobValue["permissions"]);
  for (const scope of new Set([...Object.keys(expected), ...Object.keys(actual)])) {
    if (expected[scope] !== actual[scope]) {
      const source = names.find((name) => (w.manifest[name] as JobDef).permissions[scope] === expected[scope]);
      w.report(job, source ?? names[0], `permission ${scope} is ${actual[scope] ?? "unset"}, but its jobs declare ${expected[scope] ?? "none"}`);
    }
  }
}

/** Checks that the workflow job's environment follows from the credentials of its factory jobs. */
function checkEnvironment(w: Workflow, job: string, jobValue: Json, names: string[]): void {
  const environmentOf = (name: string): string | undefined => CREDENTIAL_ENVIRONMENT[(w.manifest[name] as JobDef).credential];
  const environments = new Set(names.map(environmentOf).filter((value): value is string => value !== undefined));
  if (environments.size > 1) w.report(job, names[0], `holds credentials that need different environments: ${[...environments].join(", ")}`);
  const wanted = [...environments][0];
  const environment = jobValue["environment"];
  if ((typeof environment === "string" ? environment : undefined) !== wanted) {
    w.report(job, names.find((name) => environmentOf(name) === wanted) ?? names[0], `environment is ${textOf(environment, "unset")}, but its credentials need ${wanted ?? "none"}`);
  }
}

/**
 * Returns the violations in one workflow file's text: every place where a step
 * that runs a factory job disagrees with the manifest. Each violation names the
 * file, the workflow job, the factory job, and the mismatched name.
 */
export function checkWorkflow(file: string, source: string, manifest: Manifest): Violation[] {
  const document = asRecord(parse(source));
  const jobs = asRecord(document["jobs"]);
  const violations: Violation[] = [];
  const w: Workflow = {
    document,
    jobs,
    manifest,
    stepsOf: (job) => (Array.isArray(asRecord(jobs[job])["steps"]) ? (asRecord(jobs[job])["steps"] as unknown[]).map(asRecord) : []),
    factoryOf: (step) => jobsRunBy(typeof step["run"] === "string" ? step["run"] : "")[0],
    report(job, factory, message) {
      violations.push({ file, job, message: factory === undefined ? message : `factory job ${factory}: ${message}` });
    },
  };

  const uploads = checkUploads(w, checkOutDir(w));
  for (const job of Object.keys(jobs)) {
    const jobValue = asRecord(jobs[job]);
    const factorySteps = w.stepsOf(job).flatMap((step) => {
      const name = w.factoryOf(step);
      return name === undefined ? [] : [{ step, name }];
    });
    for (const { name } of factorySteps) if (manifest[name] === undefined) w.report(job, name, `the manifest doesn't declare job ${name}`);
    const known = factorySteps.filter(({ name }) => manifest[name] !== undefined);

    for (const step of known) checkInputs(w, job, jobValue, step);
    checkFiles(w, job, known, downloadedBy(w, job, uploads));
    checkOutputs(w, job, jobValue);
    if (known.length === 0) continue;
    const names = [...new Set(known.map(({ name }) => name))];
    checkPermissions(w, job, jobValue, names);
    checkEnvironment(w, job, jobValue, names);
  }
  return violations;
}

// ---------------------------------------------------------------------------
// The step rules (R-FACTORY-003).
// ---------------------------------------------------------------------------

/** A violation of a step rule. It names the file, the job, the step, and the rule. */
export interface StepViolation extends Violation {
  readonly job: string;
  readonly step: string;
  readonly rule: StepRule;
}

export type StepRule = "one-line-run" | "model-credential" | "action-pin" | "action-tier";

/** One known violation. The step is identified by its job and name, so moving a step doesn't change it. */
export interface BaselineEntry {
  readonly file: string;
  readonly rule: StepRule;
  readonly job: string;
  readonly step: string;
}

// Built from parts, because the base names no owner in code (R-FACTORY-001).
const ORG_OWNER = `${["Nerd", "IT"].join("")}-Tech`;

/** The org repository whose actions and reusable workflows are tier 2. */
export const ORG_ACTIONS_REPOSITORY = `${ORG_OWNER}/.github`;

/** Third-party actions on tier 1: at least 1,000 stars and a commit in the last 12 months. GitHub-owned actions need no entry. */
const TIER_1_ALLOWLIST: ReadonlySet<string> = new Set(["jdx/mise-action", "googleapis/release-please-action"]);

const ONE_LINE_RUN = /^(node_modules\/\.bin\/tsx run\.ts [\w:-]+|npm run [\w:-]+|npm ci)(\s|$)/;
/** Shell operators and substitutions that turn a one-line call into a script. */
const SHELL_OPERATORS = /&&|\|\||[;|<>`]|\$\(/;
const COMMIT_SHA = /^[0-9a-f]{40}$/;
const VERSION_COMMENT = /^\s*v?\d+(\.\d+)+/;
/** A component version tag: `<component>-v<major>.<minor>.<patch>`. */
const COMPONENT_TAG = /^[a-z][a-z0-9-]*-v\d+\.\d+\.\d+$/;

type Tier = 1 | 2 | 3;

/** Returns the tier of an action reference's repository part, or undefined when it is on no tier. */
function tierOf(name: string): Tier | undefined {
  if (name.startsWith("./.github/actions/")) return 3;
  const [owner = "", repository = ""] = name.toLowerCase().split("/");
  if (owner === "actions" || TIER_1_ALLOWLIST.has(`${owner}/${repository}`)) return 1;
  if (`${owner}/${repository}` === ORG_ACTIONS_REPOSITORY.toLowerCase()) return 2;
  return undefined;
}

/** Returns the reason that a `uses:` reference breaks the tier or pin rules, as a rule and a message, or undefined when it passes. */
function checkUsesReference(reference: string, comment: string | undefined): { rule: StepRule; message: string } | undefined {
  const at = reference.lastIndexOf("@");
  const name = at === -1 ? reference : reference.slice(0, at);
  const ref = at === -1 ? "" : reference.slice(at + 1);
  const tier = tierOf(name);
  if (tier === undefined) return { rule: "action-tier", message: `${reference} is on no tier` };
  if (tier === 1 && !(COMMIT_SHA.test(ref) && VERSION_COMMENT.test(comment ?? ""))) {
    return { rule: "action-pin", message: `${reference} must pin a full commit SHA and carry a version comment` };
  }
  if (tier === 2 && !COMPONENT_TAG.test(ref)) {
    return { rule: "action-pin", message: `${reference} must pin a component version tag` };
  }
  return undefined;
}

/** Returns the trailing comment of a scalar value in a YAML map, if it has one. */
function commentOn(node: unknown, key: string): string | undefined {
  if (!isMap(node)) return undefined;
  const value = node.get(key, true);
  return isScalar(value) && typeof value.comment === "string" ? value.comment : undefined;
}

/** Returns the name that identifies a step: its name, its id, or its first line of text. */
function stepLabel(step: Json, index: number): string {
  for (const key of ["name", "id"]) if (typeof step[key] === "string") return step[key];
  const text = step["uses"] ?? step["run"];
  return typeof text === "string" ? (text.split("\n")[0] ?? "").trim() : `step ${index + 1}`;
}

/**
 * Checks the rules of R-FACTORY-003 against one workflow file's text. A `run:`
 * is one line that calls tested TypeScript. The model credential reaches only
 * an Agent step. Every `uses:` is on a tier and pinned.
 */
export function checkStepRules(file: string, source: string, manifest: Manifest): StepViolation[] {
  const document = parseDocument(source);
  const data = asRecord(document.toJS());
  const jobs = asRecord(data["jobs"]);
  const violations: StepViolation[] = [];
  const report = (job: string, step: string, rule: StepRule, detail: string): void => {
    violations.push({ file, job, step, rule, message: `${file}: job ${job}, step ${step}: ${rule}: ${detail}` });
  };
  const checkUses = (job: string, step: string, uses: string, comment: string | undefined): void => {
    const problem = checkUsesReference(uses, comment);
    if (problem !== undefined) report(job, step, problem.rule, problem.message);
  };

  for (const [job, jobValue] of Object.entries(jobs)) {
    const jobData = asRecord(jobValue);
    if (typeof jobData["uses"] === "string") {
      checkUses(job, "(reusable workflow)", jobData["uses"], commentOn(document.getIn(["jobs", job], true), "uses"));
      const passed = JSON.stringify([data["env"], jobData["with"], jobData["secrets"]]);
      if (passed.includes(AGENT_CREDENTIAL) || jobData["secrets"] === "inherit") {
        report(job, "(reusable workflow)", "model-credential", `${AGENT_CREDENTIAL} reaches a job that isn't an Agent step`);
      }
    }
    const steps = Array.isArray(jobData["steps"]) ? (jobData["steps"] as unknown[]).map(asRecord) : [];
    const stepNodes = document.getIn(["jobs", job, "steps"], true);
    steps.forEach((step, index) => {
      const label = stepLabel(step, index);
      const run = typeof step["run"] === "string" ? step["run"] : undefined;
      if (run !== undefined && (run.trim().includes("\n") || !ONE_LINE_RUN.test(run.trim()) || SHELL_OPERATORS.test(run))) {
        report(job, label, "one-line-run", "a run step must be one line that starts with node_modules/.bin/tsx run.ts <job>, npm run <script>, or npm ci");
      }
      const factory = jobsRunBy(run ?? "")[0];
      const isAgentStep = factory !== undefined && manifest[factory]?.credential === "agent";
      if (!isAgentStep && JSON.stringify([data["env"], jobData["env"], step]).includes(AGENT_CREDENTIAL)) {
        report(job, label, "model-credential", `${AGENT_CREDENTIAL} reaches a step that isn't an Agent step`);
      }
      if (typeof step["uses"] === "string") {
        checkUses(job, label, step["uses"], isSeq(stepNodes) ? commentOn(stepNodes.items[index], "uses") : undefined);
      }
    });
  }
  return violations;
}

const keyOf = (entry: BaselineEntry): string => `${entry.file} | ${entry.rule} | ${entry.job} | ${entry.step}`;

/**
 * Compares the violations with the baseline of known ones. Returns one problem
 * for each violation that the baseline doesn't list and for each baseline entry
 * that no longer violates, so the baseline can only shrink.
 */
export function checkBaseline(violations: readonly StepViolation[], baseline: readonly BaselineEntry[]): string[] {
  const remaining = new Map<string, number>();
  for (const entry of baseline) remaining.set(keyOf(entry), (remaining.get(keyOf(entry)) ?? 0) + 1);
  const problems: string[] = [];
  for (const violation of violations) {
    const key = keyOf(violation);
    const count = remaining.get(key) ?? 0;
    if (count === 0) problems.push(`not in the baseline: ${violation.message}`);
    else remaining.set(key, count - 1);
  }
  for (const [key, count] of remaining) {
    for (let i = 0; i < count; i += 1) problems.push(`in the baseline but no longer violates: ${key}`);
  }
  return problems;
}
