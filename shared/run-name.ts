// The name of an agent run, such as `implement-7`. This module owns both
// directions of the format, so that the Test support finds the issue or pull
// request that a run works on.

type NamedFlow = "implement" | "address";

/** Returns the name of the run that `flow` starts for an issue or pull request. */
export function runName(flow: NamedFlow, number: number): string {
  return `${flow}-${number}`;
}

/** Returns the issue or pull request number in a name that `runName` made for `flow`, or undefined for any other name. */
export function numberInRunName(flow: NamedFlow, name: string): number | undefined {
  const match = /^([a-z]+)-(\d+)$/.exec(name);
  return match?.[1] === flow ? Number(match[2]) : undefined;
}
