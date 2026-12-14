// Reads the `blocked-by` attribute that the specifier may put on a `<spec>`
// tag, and checks the sibling references in it. The apply job writes the
// links and checks the `#N` issues (R-FACTORY-005).

/** The Dependencies that one Spec declares with `blocked-by`. */
export interface BlockedBy {
  /** The sibling Specs this Spec waits for, as 0-based indexes into the run's specs, in the order declared. */
  readonly specIndexes: readonly number[];
  /** The existing issues this Spec waits for, by number, in the order declared. Not checked here. */
  readonly issues: readonly number[];
}

/** One `<spec>` block that the specifier wrote. */
export interface SpecBlock {
  readonly text: string;
  readonly blockedBy: BlockedBy;
}

const NONE: BlockedBy = { specIndexes: [], issues: [] };
const USAGE = 'write sibling positions and #N issues separated by spaces, such as <spec blocked-by="1 #42">';

/** Reads the attributes of one `<spec>` tag. Returns the declared Dependencies, or a problem. */
function readAttributes(attributes: string, position: number): BlockedBy | string {
  if (attributes.trim() === "") {
    return NONE;
  }
  const match = /^\s+blocked-by="([^"]*)"\s*$/.exec(attributes);
  if (match === null) {
    return `spec ${position} has a malformed <spec> tag: the only attribute it may have is blocked-by; ${USAGE}`;
  }
  const tokens = (match[1] ?? "").split(/\s+/).filter((token) => token !== "");
  if (tokens.length === 0) {
    return `spec ${position} has an empty blocked-by attribute; leave it out, or ${USAGE}`;
  }
  const specIndexes: number[] = [];
  const issues: number[] = [];
  for (const token of tokens) {
    const reference = /^(#?)([1-9][0-9]*)$/.exec(token);
    if (reference === null) {
      return `spec ${position} has a malformed blocked-by attribute: "${token}" is neither a position nor an #N issue; ${USAGE}`;
    }
    const value = Number(reference[2]);
    const list = reference[1] === "#" ? issues : specIndexes;
    const entry = reference[1] === "#" ? value : value - 1;
    if (!list.includes(entry)) {
      list.push(entry);
    }
  }
  return { specIndexes, issues };
}

/** Returns one cycle among the declared sibling links, as 0-based indexes, or undefined when there is none. */
function findCycle(edges: readonly (readonly number[])[]): number[] | undefined {
  const state = edges.map(() => "new" as "new" | "open" | "done");
  const path: number[] = [];
  const visit = (node: number): number[] | undefined => {
    state[node] = "open";
    path.push(node);
    for (const next of edges[node] ?? []) {
      if (state[next] === "open") {
        return [...path.slice(path.indexOf(next)), next];
      }
      if (state[next] === "new") {
        const cycle = visit(next);
        if (cycle !== undefined) {
          return cycle;
        }
      }
    }
    path.pop();
    state[node] = "done";
    return undefined;
  };
  for (const node of edges.keys()) {
    if (state[node] === "new") {
      const cycle = visit(node);
      if (cycle !== undefined) {
        return cycle;
      }
    }
  }
  return undefined;
}

/** Returns each bad sibling reference: a position out of range, a Spec that waits for itself, or a cycle. */
function siblingProblems(blocks: readonly SpecBlock[]): string[] {
  const problems: string[] = [];
  const edges = blocks.map((block, index) => {
    const position = index + 1;
    return block.blockedBy.specIndexes.filter((target) => {
      if (target >= blocks.length) {
        problems.push(`spec ${position} names spec ${target + 1} in blocked-by, but the output has only ${blocks.length} spec${blocks.length === 1 ? "" : "s"}`);
        return false;
      }
      if (target === index) {
        problems.push(`spec ${position} names itself in blocked-by; a spec can't wait for itself`);
        return false;
      }
      if (index === 0) {
        problems.push(`spec 1 names spec ${target + 1} in blocked-by, which makes a cycle: each extra spec already waits for spec 1`);
        return false;
      }
      return true;
    });
  });
  const cycle = findCycle(edges);
  if (cycle !== undefined) {
    problems.push(`specs ${cycle.slice(0, -1).map((index) => index + 1).join(", ")} wait for each other in blocked-by (${cycle.map((index) => `spec ${index + 1}`).join(" → ")}); remove one of those links`);
  }
  return problems;
}

/**
 * Returns each `<spec>` block in the specifier's output, with its declared
 * Dependencies, and the problems of the `blocked-by` attributes. A problem
 * names the Spec by its 1-based position.
 */
export function parseSpecBlocks(output: string): { blocks: SpecBlock[]; problems: string[] } {
  const problems: string[] = [];
  const blocks = [...output.matchAll(/<spec(\s[^>]*)?>([\s\S]*?)<\/spec>/g)].map((match, index): SpecBlock => {
    const blockedBy = readAttributes(match[1] ?? "", index + 1);
    if (typeof blockedBy === "string") {
      problems.push(blockedBy);
    }
    return { text: (match[2] ?? "").trim(), blockedBy: typeof blockedBy === "string" ? NONE : blockedBy };
  });
  return { blocks, problems: [...problems, ...siblingProblems(blocks)] };
}
