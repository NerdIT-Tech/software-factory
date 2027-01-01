// PROTOTYPE for issue #422. Throwaway code: never merge it.
// specApply as Steps that share declared keys. The helpers at the end of jobs.ts are passed in unchanged.

import type { Issue } from "../../shared/issue.ts";
import { applyEvent } from "../../shared/issue.ts";
import { LABELS, scopeLabel } from "../../shared/labels.ts";
import { stageOf } from "../../shared/lifecycle.ts";
import { stripScopeSuffixes } from "../../shared/scope-suffix.ts";
import { isSplitFrom, specCommentText, splitNote } from "../apply-comment.ts";
import { failSpec, limitComment, syncScopeLabel, syncTitle } from "../jobs.ts";
import { planLinks, writeLinks, type Link } from "../links.ts";
import { specMessage } from "../messages.ts";
import { composeBody, originalNoteOf } from "../spec-output.ts";
import type { ScopedSpec, SpecResult } from "../steps.ts";
import { openStories } from "../stories.ts";
import { key, keyedStep, Stop, type KeyedStep } from "./runner.ts";

type Specs = readonly [ScopedSpec, ...ScopedSpec[]];

/** What a plan must satisfy for the base to reuse issues on a rerun, whoever wrote the plan. */
function planProblems(plan: Specs): string[] {
  const problems: string[] = [];
  const scopes = plan.slice(1).map((s) => s.scope);
  if (new Set(scopes).size < scopes.length) problems.push("two extra Specs share a scope, so a rerun can't tell them apart");
  plan.forEach((spec, at) => {
    const titles = spec.stories.map((s) => s.title);
    if (new Set(titles).size < titles.length) problems.push(`Spec ${at + 1} has two Stories with one title`);
    if (spec.blockedBy.specIndexes.some((i) => plan[i] === undefined)) problems.push(`Spec ${at + 1} waits for a Spec that isn't in the plan`);
    if (spec.stories.some((s) => s.blockedBy.specIndexes.some((i) => spec.stories[i] === undefined))) problems.push(`Spec ${at + 1} has a Story that waits for a Story that isn't in the plan`);
  });
  return problems;
}

export const K = {
  issue: key<Issue>("issue"),
  result: key<SpecResult>("result"),
  specBase: key<string | undefined>("specBase"),
  fetched: key<Issue>("fetched", { volatile: true }),
  current: key<Issue>("current", { volatile: true }),
  repeated: key<boolean>("repeated", { volatile: true }),
  judged: key<SpecResult>("judged"),
  specs: key<Specs>("specs"),
  plan: key<Specs>("plan", { check: planProblems }),
  bodyWritten: key<true>("bodyWritten"),
  issueType: key<string | undefined>("issueType", { volatile: true }),
  parentTitle: key<string>("parentTitle", { volatile: true }),
  openCandidates: key<readonly Issue[]>("openCandidates", { volatile: true }),
  extras: key<readonly { number: number; title: string }[]>("extras", { volatile: true }),
  storyLinks: key<readonly Link[]>("storyLinks", { volatile: true }),
  opening: key<readonly { number: number; stories: readonly number[] }[]>("opening", { volatile: true }),
  notes: key<readonly string[]>("notes", { collects: true }),
};

const knownScopes = (specs: Specs, current: Issue) => (name: string): boolean => specs.some((s) => s.scope === name) || current.labels.includes(scopeLabel(name));

export const APPLY_STEPS: readonly KeyedStep[] = [
  keyedStep({
    name: "read-issue", access: "read", reads: { issue: K.issue }, provides: { fetched: K.fetched },
    run: async ({ issue }, host) => ({ fetched: await host.issues.view(issue.number) }),
  }),
  keyedStep({
    name: "check-stage", access: "none", reads: { fetched: K.fetched }, provides: { current: K.current, repeated: K.repeated },
    run: ({ fetched }) => {
      const stage = stageOf(fetched.labels);
      if (stage !== "NeedsSpec" && stage !== "Respeccing" && stage !== "Specced") {
        console.log(`Skipping: issue #${fetched.number} is at stage ${stage}.`);
        return new Stop(`at ${stage}`);
      }
      return { current: fetched, repeated: stage === "Specced" };
    },
  }),
  keyedStep({
    name: "record-limit", access: "write", reads: { result: K.result, current: K.current, repeated: K.repeated }, provides: { judged: K.judged },
    run: async ({ result, current, repeated }, host) => {
      if (result.limit === undefined) return { judged: result };
      if (!repeated && !current.labels.includes(LABELS.waiting)) {
        await host.issues.comment(current.number, limitComment(result.limit));
        await applyEvent(host as never, current.number, "limit-hit");
      }
      return new Stop("usage limit");
    },
  }),
  keyedStep({
    name: "record-failure", access: "write", reads: { judged: K.judged, current: K.current, repeated: K.repeated }, provides: { specs: K.specs },
    run: async ({ judged, current, repeated }, host) => {
      const [first, ...others] = judged.specs ?? [];
      if (judged.ok && first !== undefined) return { specs: [first, ...others] as const };
      if (!repeated) await failSpec(host as never, current.number, judged.problems);
      return new Stop("failed result");
    },
  }),
  keyedStep({
    name: "plan-issues", access: "none", replaceable: true, reads: { specs: K.specs }, provides: { plan: K.plan },
    run: ({ specs }) => ({ plan: specs }),
  }),
  keyedStep({
    name: "write-body", access: "write", reads: { plan: K.plan, current: K.current, repeated: K.repeated, specBase: K.specBase }, provides: { bodyWritten: K.bodyWritten },
    run: async ({ plan, current, repeated, specBase }, host) => {
      if (!repeated) await host.issues.setBody(current.number, composeBody(plan[0].text, originalNoteOf(current.body), specBase));
      return { bodyWritten: true as const };
    },
  }),
  keyedStep({
    name: "move-stage", access: "write", reads: { current: K.current, repeated: K.repeated, bodyWritten: K.bodyWritten }, provides: {},
    run: async ({ current, repeated }, host) => {
      if (!repeated) await applyEvent(host as never, current.number, "spec-finished");
      return {};
    },
  }),
  keyedStep({
    name: "set-issue-type", access: "write", reads: { plan: K.plan, current: K.current }, provides: { issueType: K.issueType },
    run: async ({ plan, current }, host) => {
      if (current.issueType === undefined && plan[0].issueType !== undefined) await host.issues.setIssueType(current.number, plan[0].issueType);
      return { issueType: current.issueType ?? plan[0].issueType };
    },
  }),
  keyedStep({
    name: "sync-title", access: "write", reads: { specs: K.specs, plan: K.plan, current: K.current }, provides: { parentTitle: K.parentTitle, notes: K.notes },
    run: async ({ specs, plan, current }, host) => {
      const notes: string[] = [];
      return { parentTitle: await syncTitle(host as never, current, plan[0].scope, knownScopes(specs, current), notes), notes };
    },
  }),
  keyedStep({
    name: "sync-scope-label", access: "write", reads: { plan: K.plan, current: K.current }, provides: {},
    run: async ({ plan, current }, host) => {
      await syncScopeLabel(host as never, current, plan[0].scope);
      return {};
    },
  }),
  keyedStep({
    name: "open-extra-specs", access: "write",
    reads: { specs: K.specs, plan: K.plan, current: K.current, issueType: K.issueType, specBase: K.specBase },
    provides: { openCandidates: K.openCandidates, extras: K.extras },
    run: async ({ specs, plan, current, issueType, specBase }, host) => {
      const openCandidates = await host.issues.list(LABELS.candidate);
      const extras: { number: number; title: string }[] = [];
      for (const spec of plan.slice(1)) {
        const found = openCandidates.find((other) => other.labels.includes(scopeLabel(spec.scope)) && isSplitFrom(current.number, other.body));
        const title = found?.title ?? specMessage("title.scope", { title: stripScopeSuffixes(current.title, knownScopes(specs, current)).title, scope: spec.scope });
        const number = found?.number ?? (await host.issues.create({ title, body: composeBody(spec.text, splitNote(current.number), specBase), labels: [LABELS.candidate, scopeLabel(spec.scope)], issueType }));
        extras.push({ number, title });
      }
      return { openCandidates, extras };
    },
  }),
  keyedStep({
    name: "open-stories", access: "write",
    reads: { plan: K.plan, current: K.current, parentTitle: K.parentTitle, extras: K.extras, issueType: K.issueType, specBase: K.specBase },
    provides: { storyLinks: K.storyLinks, opening: K.opening, notes: K.notes },
    run: async ({ plan, current, parentTitle, extras, issueType, specBase }, host) => {
      const out = { storyLinks: [] as Link[], opening: [] as { number: number; stories: number[] }[], notes: [] as string[] };
      for (const [at, parent] of [{ number: current.number, title: parentTitle }, ...extras].entries()) {
        const spec = plan[at] as ScopedSpec;
        const { numbers, links, notes } = await openStories(host as never, { ...parent, scope: spec.scope, issueType }, spec.stories, specBase);
        out.storyLinks.push(...links);
        out.notes.push(...notes);
        out.opening.push({ number: parent.number, stories: numbers });
      }
      return out;
    },
  }),
  keyedStep({
    name: "write-links", access: "write", reads: { plan: K.plan, current: K.current, extras: K.extras, storyLinks: K.storyLinks }, provides: { notes: K.notes },
    run: async ({ plan, current, extras, storyLinks }, host) => ({
      notes: await writeLinks(host as never, [...planLinks(current.number, plan, extras.map((e) => e.number)), ...storyLinks]),
    }),
  }),
  keyedStep({
    name: "write-comment", access: "write",
    reads: { current: K.current, repeated: K.repeated, extras: K.extras, openCandidates: K.openCandidates, opening: K.opening, notes: K.notes }, provides: {},
    run: async ({ current, repeated, extras, openCandidates, opening, notes }, host) => {
      if (!repeated) await host.issues.comment(current.number, await specCommentText(host as never, { origin: current.number, opened: extras.map((e) => e.number), openCandidates, skipped: notes, parents: opening }));
      return {};
    },
  }),
];
