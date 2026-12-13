// The step contract. A step is one named action that does one thing. A step
// group is an ordered set of steps that each take the previous step's output.
//
// A deterministic step never gets the model runner. Only an agentic step does.
// A step that fails in a normal way returns a failure value and keeps flowing.
// A step that throws makes the group throw a StepError that names the step.

import type { FactoryHost } from "./host.ts";

/** What a deterministic step sees of the host: everything except the model runner. */
export type DeterministicHost = Omit<FactoryHost, "agent">;

export interface DeterministicStep<In, Out> {
  readonly name: string;
  readonly kind: "deterministic";
  readonly run: (input: In, host: DeterministicHost) => Out | Promise<Out>;
}

export interface AgenticStep<In, Out> {
  readonly name: string;
  readonly kind: "agentic";
  readonly run: (input: In, host: FactoryHost) => Out | Promise<Out>;
}

export type Step<In, Out> = DeterministicStep<In, Out> | AgenticStep<In, Out>;

export function deterministicStep<In, Out>(name: string, run: DeterministicStep<In, Out>["run"]): DeterministicStep<In, Out> {
  return { name, kind: "deterministic", run };
}

export function agenticStep<In, Out>(name: string, run: AgenticStep<In, Out>["run"]): AgenticStep<In, Out> {
  return { name, kind: "agentic", run };
}

/** The error a step group throws when a step throws. */
export class StepError extends Error {
  readonly step: string;
  readonly group: string;
  constructor(group: string, step: string, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`step "${step}" of ${group} failed: ${reason}`, { cause });
    this.name = "StepError";
    this.group = group;
    this.step = step;
  }
}

export interface StepGroup<In, Out> {
  run(host: FactoryHost, input: In): Promise<Out>;
}

/** Hides the model runner, so that a deterministic step can't reach it even by a cast. */
function withoutAgent(host: FactoryHost): DeterministicHost {
  return new Proxy(host, {
    get(target, property) {
      if (property === "agent") return undefined;
      const value: unknown = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

type AnyStep = Step<never, unknown>;

// One overload per group length, up to five steps. Add the next overload
// when a job group needs a longer group.
export function stepGroup<A, B>(name: string, s1: Step<A, B>): StepGroup<A, B>;
export function stepGroup<A, B, C>(name: string, s1: Step<A, B>, s2: Step<B, C>): StepGroup<A, C>;
export function stepGroup<A, B, C, D>(name: string, s1: Step<A, B>, s2: Step<B, C>, s3: Step<C, D>): StepGroup<A, D>;
export function stepGroup<A, B, C, D, E>(name: string, s1: Step<A, B>, s2: Step<B, C>, s3: Step<C, D>, s4: Step<D, E>): StepGroup<A, E>;
export function stepGroup<A, B, C, D, E, F>(
  name: string,
  s1: Step<A, B>,
  s2: Step<B, C>,
  s3: Step<C, D>,
  s4: Step<D, E>,
  s5: Step<E, F>,
): StepGroup<A, F>;
export function stepGroup(name: string, ...steps: AnyStep[]): StepGroup<unknown, unknown> {
  return {
    async run(host, input) {
      let value: unknown = input;
      for (const step of steps) {
        try {
          const run = step.run as (input: unknown, host: FactoryHost | DeterministicHost) => unknown;
          value = await run(value, step.kind === "agentic" ? host : withoutAgent(host));
        } catch (error) {
          throw new StepError(name, step.name, error);
        }
      }
      return value;
    },
  };
}
