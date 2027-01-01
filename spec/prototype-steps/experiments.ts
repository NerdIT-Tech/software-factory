// PROTOTYPE for issue #422. Run: npx tsx spec/prototype-steps/experiments.ts
import { spawnSync } from "node:child_process";
import type { RepoConfig } from "../../shared/config.ts";
import { LABELS } from "../../shared/labels.ts";
import { FakeHost } from "../../test/fake-host.ts";
import { fixtureConfig } from "../../test/fixture-config.ts";
import { specApply } from "../jobs.ts";
import type { ScopedSpec, SpecResult } from "../steps.ts";
import { APPLY_STEPS, K } from "./apply-steps.ts";
import { specApply as legacyApply } from "./legacy-jobs.ts";
import { keyedStep, orderProblems, type KeyedStep } from "./runner.ts";

console.log = ((log) => (...a: unknown[]) => { if (!String(a[0]).startsWith("Skipping")) log(...a); })(console.log);
type Apply = typeof specApply;
const none = { specIndexes: [], issues: [] };
const story = (title: string, after: number[] = []) => ({ title, text: `## User story\n${title}`, blockedBy: { specIndexes: after, issues: [] } });
const spec = (scope: string, stories: ScopedSpec["stories"] = [], extra: Partial<ScopedSpec> = {}): ScopedSpec => ({ text: `## Spec for ${scope}`, scope, blockedBy: none, stories, ...extra });
const ok = (...specs: ScopedSpec[]): SpecResult => ({ ok: true, problems: [], specs });

const SCENARIOS: Record<string, { title?: string; labels?: string[]; result: SpecResult }> = {
  plain: { result: ok(spec("widget")) },
  "split, Stories, type, retitle": {
    title: "Make it fast (gadget)", labels: ["scope: gadget"],
    result: ok(spec("widget", [story("One"), story("Two", [0])], { issueType: "Bug" }), spec("gadget", [story("Three"), story("Four")]), spec("gizmo", [], { blockedBy: { specIndexes: [1], issues: [1, 999] } })),
  },
  failure: { result: { ok: false, problems: ["bad"] } },
  limit: { result: { ok: false, problems: [], limit: {} } },
  Blocked: { labels: [LABELS.blocked], result: ok(spec("widget")) },
};

const WRITES = ["setBody", "setTitle", "setIssueType", "create", "comment", "editLabels", "addBlockedBy", "addSubIssue"] as const;
/** Runs one scenario and its rerun. `dieAt` stops the process at that write, before or after it lands. */
async function trial(apply: Apply, name: string, options: { dieAt?: number; after?: boolean; config?: RepoConfig } = {}) {
  const s = SCENARIOS[name]!;
  const host = new FakeHost();
  const number = host.addIssue({ title: s.title ?? "Make it fast", body: "note", labels: [LABELS.spec, ...(s.labels ?? [])] });
  const trace: string[] = [];
  let count = 0, dead = false;
  const issues = host.issues as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>;
  for (const method of Object.keys(issues)) {
    const real = issues[method]!.bind(issues);
    issues[method] = async (...args) => {
      if (dead) throw new Error("process is dead");
      if (!(WRITES as readonly string[]).includes(method)) return real(...args);
      const at = ++count;
      if (at === options.dieAt && !options.after) { dead = true; throw new Error("killed"); }
      trace.push(`${method} ${JSON.stringify(args)}`);
      const value = await real(...args);
      if (at === options.dieAt) { dead = true; throw new Error("killed"); }
      return value;
    };
  }
  const input = { issue: await host.issues.view(number), result: s.result, ...(options.config ? { config: options.config } : {}) };
  const errors: string[] = [];
  for (let run = 0; run < 2; run++) {
    dead = false;
    trace.push(`-- run ${run + 1}`);
    await apply(host, input).catch((e: unknown) => errors.push((e as Error).message));
  }
  const titles = [...host.issueStore.values()].map((i) => `${i.title} [${i.labels.filter((l) => l.startsWith("scope")).join()}]`);
  return { trace, writes: count, errors, titles, duplicates: titles.length - new Set(titles).size, second: trace.slice(trace.indexOf("-- run 2") + 1), state: JSON.stringify([[...host.issueStore], [...host.parentStore], [...host.blockedByStore], host.dispatches]) };
}

console.log("\n1. Same writes and same end state as the original, with the process killed at each write");
for (const name of Object.keys(SCENARIOS)) {
  const total = (await trial(legacyApply as Apply, name)).writes;
  let same = 0, all = 0;
  const dup: string[] = [];
  for (const after of [false, true]) for (let dieAt = 0; dieAt <= total; dieAt++) {
    const [a, b] = [await trial(legacyApply as Apply, name, { dieAt, after }), await trial(specApply, name, { dieAt, after })];
    all++;
    if (a.state === b.state && a.trace.join() === b.trace.join()) same++;
    else console.log("   DIFFERS", name, dieAt, after);
    if (a.duplicates > 0) dup.push(`${after ? "after" : "before"} ${a.trace.filter((t) => !t.startsWith("--"))[dieAt - 1]?.slice(0, 70) ?? "?"}`);
  }
  console.log(`   ${name}: ${same}/${all} identical; duplicates in the ORIGINAL after a kill and rerun: ${dup.length}`);
  for (const d of dup) console.log(`      killed ${d}`);
}

console.log("\n2. An Adopter's plan-issues, run twice");
const plan = (name: string, run: (specs: readonly [ScopedSpec, ...ScopedSpec[]]) => ScopedSpec[], extra: Partial<KeyedStep> = {}): RepoConfig => ({
  ...fixtureConfig,
  prototypeSteps: { "spec:apply": { "plan-issues": { ...keyedStep({ name, access: "none", reads: { specs: K.specs }, provides: { plan: K.plan }, run: ({ specs }) => ({ plan: run(specs) as never }) }), ...extra } } },
});
const full = "split, Stories, type, retitle";
const report = async (label: string, config: RepoConfig) => {
  const t = await trial(specApply, full, { config });
  console.log(`\n   ${label}\n      issues: ${t.titles.length}, duplicates: ${t.duplicates}, writes in run 2: ${t.second.length}`);
  for (const title of t.titles) console.log(`        ${title}`);
  const links = (JSON.parse(t.state) as [unknown, unknown, [number, number[]][]])[2];
  for (const [n, blockers] of links) if (blockers.includes(n)) console.log(`      WRONG LINK: issue ${n} waits for itself`);
  for (const e of new Set(t.errors)) console.log(`      error: ${e.replaceAll("\n", "\n             ")}`);
  if (t.errors.length > 0) console.log(`      writes before the error: ${t.trace.filter((x) => !x.startsWith("--")).length}`);
};
await report("the base's own plan", fixtureConfig);
await report("open no Stories: fold them into the Spec", plan("fold-stories", (s) => s.map((x) => ({ ...x, text: [x.text, ...x.stories.map((y) => y.text)].join("\n\n"), stories: [] }))));
await report("add a docs Story to every Spec", plan("docs-story", (s) => s.map((x) => ({ ...x, stories: [...x.stories, story("Document it")] }))));
await report("two extra Specs in one scope", plan("same-scope", (s) => s.map((x, i) => (i === 0 ? x : { ...x, scope: "gadget" }))));
await report("drops a Spec that another one waits for", plan("drop", (s) => [s[0], s[2]!]));
await report("random titles", plan("random", (s) => s.map((x) => ({ ...x, stories: x.stories.map((y) => ({ ...y, title: `${y.title} ${Math.random()}` })) }))));
await report("writes to the Tracker", plan("writer", () => [], { run: (async (_: never, host: { issues: { create(i: object): Promise<number> } }) => host.issues.create({})) as never }));
const byType = plan("by-type", () => [], {
  reads: { specs: K.specs, current: K.current },
  run: (({ specs, current }: { specs: ScopedSpec[]; current: { issueType?: string } }) => ({ plan: specs.map((x) => ({ ...x, stories: x.stories.map((y) => ({ ...y, title: `${current.issueType ?? "Change"}: ${y.title}` })) })) })) as never,
});
await report("names Stories from the issue's current type", byType).catch(console.log);
process.env["PROTO_ALLOW_VOLATILE"] = "1";
await report("the same, with the volatile-key check off", byType);
delete process.env["PROTO_ALLOW_VOLATILE"];
let bad = 0, runs = 0;
const docs = plan("docs-story", (s) => s.map((x) => ({ ...x, stories: [...x.stories, story("Document it")] })));
const total = (await trial(specApply, full, { config: docs })).writes;
const where = new Set<string>();
for (const after of [false, true]) for (let dieAt = 1; dieAt <= total; dieAt++) {
  const t = await trial(specApply, full, { config: docs, dieAt, after }); runs++;
  if (t.duplicates > 0) { bad++; where.add(`${after ? "after" : "before"} ${t.trace.filter((x) => !x.startsWith("--"))[dieAt - 1]?.split(" ")[0]}`); }
}
console.log(`\n   docs-story killed at each write: ${bad}/${runs} leave a duplicate (${[...where].join(", ")})`);

console.log("\n3. Every move of one Step to another place");
const inputs = { issue: K.issue, result: K.result, specBase: K.specBase };
const seen = new Set<string>();
let refused = 0; const legal: number[][] = [];
for (let from = 0; from < APPLY_STEPS.length; from++) for (let to = 0; to < APPLY_STEPS.length; to++) {
  const order = APPLY_STEPS.map((_, i) => i); order.splice(to, 0, ...order.splice(from, 1));
  const id = order.join(); if (from === to || seen.has(id)) continue; seen.add(id);
  if (orderProblems(inputs, order.map((i) => APPLY_STEPS[i]!)).length > 0) refused++; else legal.push(order);
}
console.log(`   ${seen.size} orders: the loader refuses ${refused} and accepts ${legal.length}`);
// Ends of a killed run and its rerun, compared with an uninterrupted run.
async function kills(order: readonly number[]) {
  process.env["PROTO_ORDER"] = order.join();
  const n = (await trial(specApply, full)).writes;
  const ends = { "no Spec in the issue": 0, "no comment": 0, "two comments": 0, "extra issues": 0 };
  for (const after of [false, true]) for (let dieAt = 1; dieAt <= n; dieAt++) {
    const t = await trial(specApply, full, { dieAt, after });
    const origin = (JSON.parse(t.state) as [[number, { body: string; comments: string[] }][]])[0][0]![1];
    if (!origin.body.includes("## Spec for widget")) ends["no Spec in the issue"]++;
    if (origin.comments.length === 0) ends["no comment"]++;
    if (origin.comments.length > 1) ends["two comments"]++;
    if (t.titles.length > 7) ends["extra issues"]++;
  }
  delete process.env["PROTO_ORDER"];
  return `${Object.entries(ends).map(([k, v]) => `${k} ${v}`).join(", ")} (of ${n * 2} kills)`;
}
function tests(order: readonly number[]) {
  const r = spawnSync("npx", ["tsx", "--test", "--test-reporter=tap", "test/spec.test.ts"], { env: { ...process.env, PROTO_ORDER: order.join() }, encoding: "utf8" });
  return /^# fail (\d+)/m.exec(r.stdout)?.[1];
}
const base = APPLY_STEPS.map((_, i) => i);
console.log(`   today's order: failed tests ${tests(base)}; ${await kills(base)}`);
const swapped = [0, 1, 2, 3, 4, 6, 5, ...base.slice(7)];
console.log(`   Stage move before the body write: ${orderProblems(inputs, swapped.map((i) => APPLY_STEPS[i]!)).join("; ")}`);
process.env["PROTO_SKIP_ORDER_CHECK"] = "1";
console.log(`      forced past the loader: failed tests ${tests(swapped)}; ${await kills(swapped)}`);
const late = [0, 1, 2, 3, 4, 5, 6, 7, 9, 10, 11, 8, 12, 13];
console.log(`   title change after the Stories, forced: failed tests ${tests(late)}`);
delete process.env["PROTO_SKIP_ORDER_CHECK"];
for (const order of legal) console.log(`   ${order.slice(4).map((i) => APPLY_STEPS[i]!.name).join(" > ")}\n      failed tests ${tests(order)}; ${await kills(order)}`);
