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

import { parse } from "yaml";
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
  factoryOf(step: Json): string | undefined;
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
      if (!String(step["uses"] ?? "").startsWith("actions/upload-artifact")) continue;
      const withBlock = asRecord(step["with"]);
      const files = new Set<string>();
      for (const line of String(withBlock["path"] ?? "").split("\n").map((entry) => entry.trim()).filter(Boolean)) {
        if (outDir === undefined || !line.startsWith(`${outDir}/`)) continue;
        const name = line.slice(outDir.length + 1);
        files.add(name);
        if (!declared.has(name)) w.report(job, firstFactoryIn(w, job), `uploads ${name}, which no factory job in this workflow declares`);
      }
      list.push({ name: String(withBlock["name"] ?? "artifact"), files });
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
    if (!String(step["uses"] ?? "").startsWith("actions/download-artifact")) continue;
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
    w.report(job, names.find((name) => environmentOf(name) === wanted) ?? names[0], `environment is ${String(environment ?? "unset")}, but its credentials need ${wanted ?? "none"}`);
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
