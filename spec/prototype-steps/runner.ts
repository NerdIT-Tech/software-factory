// PROTOTYPE for issue #422. Throwaway code: never merge it.
// A Step runner where Steps share declared keys instead of passing one output along.

import type { FactoryHost } from "../../shared/host.ts";
import { StepError } from "../../shared/step.ts";

export interface Key<T> {
  readonly name: string;
  /** Every provider adds to a list. A reader must come after all of them. */
  readonly collects?: boolean;
  /** The value came from reading the Tracker, so a rerun can see a different one. */
  readonly volatile?: boolean;
  /** Problems with a provided value, whoever provided it. */
  readonly check?: (value: T) => string[];
  /** Type only. */
  readonly _type?: T;
}
export const key = <T>(name: string, options: Omit<Key<T>, "name" | "_type"> = {}): Key<T> => ({ name, ...options });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Keys = Readonly<Record<string, Key<any>>>;
type Values<K extends Keys> = { readonly [P in keyof K]: K[P] extends Key<infer T> ? T : never };
export type Access = "none" | "read" | "write";
type Host = Omit<FactoryHost, "agent">;

export class Stop {
  readonly reason: string;
  constructor(reason: string) {
    this.reason = reason;
  }
}

export interface KeyedStep {
  readonly name: string;
  readonly access: Access;
  readonly reads: Keys;
  readonly provides: Keys;
  /** Set on a Step that an Adopter may replace. */
  readonly replaceable?: boolean;
  readonly run: (input: never, host: Host) => unknown;
}

export function keyedStep<R extends Keys, P extends Keys>(step: {
  name: string;
  access: Access;
  reads: R;
  provides: P;
  replaceable?: boolean;
  run: (input: Values<R>, host: Host) => Values<P> | Stop | Promise<Values<P> | Stop>;
}): KeyedStep {
  return step as unknown as KeyedStep;
}

/** Everything wrong with an order, found without running it. */
export function orderProblems(inputs: Keys, steps: readonly KeyedStep[]): string[] {
  const problems: string[] = [];
  const have = new Map(Object.values(inputs).map((k) => [k.name, "the Job"]));
  steps.forEach((step, at) => {
    for (const k of Object.values(step.reads)) {
      if (!have.has(k.name)) problems.push(`"${step.name}" reads "${k.name}", which no earlier Step provides`);
      const later = k.collects ? steps.slice(at + 1).filter((s) => Object.values(s.provides).some((p) => p.name === k.name)) : [];
      for (const s of later) problems.push(`"${step.name}" reads "${k.name}" before "${s.name}" adds to it`);
    }
    for (const k of Object.values(step.provides)) {
      if (have.has(k.name) && !k.collects) problems.push(`"${step.name}" provides "${k.name}", which ${have.get(k.name) ?? ""} already provides`);
      have.set(k.name, `"${step.name}"`);
    }
  });
  return problems;
}

const RANK: Record<Access, number> = { none: 0, read: 1, write: 2 };

/** Swaps in an Adopter's Steps, or throws with every reason that one doesn't fit. */
export function replaceSteps(steps: readonly KeyedStep[], replacements: Readonly<Record<string, KeyedStep>>): KeyedStep[] {
  const problems: string[] = [];
  for (const [name, next] of Object.entries(replacements)) {
    const old = steps.find((s) => s.name === name);
    if (!old?.replaceable) {
      problems.push(`"${name}" isn't a replaceable Step`);
      continue;
    }
    const names = (keys: Keys): string => Object.values(keys).map((k) => k.name).sort().join(", ");
    if (names(old.provides) !== names(next.provides)) problems.push(`"${next.name}" must provide exactly: ${names(old.provides)}`);
    if (RANK[next.access] > RANK[old.access]) problems.push(`"${next.name}" asks for ${next.access} access, but "${name}" has ${old.access}`);
    for (const k of Object.values(next.reads)) if (k.volatile && !process.env["PROTO_ALLOW_VOLATILE"]) problems.push(`"${next.name}" reads "${k.name}", which can change between a run and its rerun`);
  }
  if (problems.length > 0) throw new Error(problems.join("\n"));
  return steps.map((s) => replacements[s.name] ?? s);
}

const READS = new Set(["view", "list", "listRecentlyUpdated", "find", "editHistory", "blockedBy", "blocking", "parent", "subIssues"]);

function hostFor(host: FactoryHost, step: KeyedStep): Host {
  const refuse = (what: string) => () => {
    throw new Error(`"${step.name}" has ${step.access} access and can't use ${what}`);
  };
  return new Proxy(host, {
    get(target, property) {
      const name = String(property);
      if (name === "agent") return undefined;
      if (step.access === "none") return refuse(name)();
      if (step.access === "read") {
        if (name !== "issues") return refuse(name)();
        return new Proxy(target.issues, { get: (issues, method) => (READS.has(String(method)) ? (Reflect.get(issues, method) as () => unknown).bind(issues) : refuse(`issues.${String(method)}`)) });
      }
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? (value.bind(target) as unknown) : value;
    },
  });
}

export async function runSteps(group: string, inputs: readonly (readonly [Pick<Key<unknown>, "name">, unknown])[], steps: readonly KeyedStep[], host: FactoryHost): Promise<Stop | undefined> {
  const problems = orderProblems(Object.fromEntries(inputs.map(([k]) => [k.name, { name: k.name }])), steps);
  if (problems.length > 0 && !process.env["PROTO_SKIP_ORDER_CHECK"]) throw new Error(problems.join("\n"));
  const bag = new Map<string, unknown>(inputs.map(([k, v]) => [k.name, v]));
  for (const step of steps) {
    try {
      const input = Object.fromEntries(Object.entries(step.reads).map(([as, k]) => [as, bag.get(k.name)]));
      const output = await (step.run as (input: unknown, host: Host) => unknown)(input, hostFor(host, step));
      if (output instanceof Stop) return output;
      for (const [as, k] of Object.entries(step.provides)) {
        const value = (output as Record<string, unknown>)[as];
        const bad = (k.check as ((v: unknown) => string[]) | undefined)?.(value) ?? [];
        if (bad.length > 0) throw new Error(`"${k.name}" is wrong: ${bad.join("; ")}`);
        bag.set(k.name, k.collects ? [...((bag.get(k.name) as unknown[] | undefined) ?? []), ...(value as unknown[])] : value);
      }
    } catch (error) {
      throw new StepError(group, step.name, error);
    }
  }
  return undefined;
}
