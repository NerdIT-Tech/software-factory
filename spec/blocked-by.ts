// Reads the `<spec>` blocks of the specifier's output, the `<story>` blocks
// nested in them, and the `blocked-by` attribute that either tag may carry.
// It checks the sibling references of Specs. The apply job writes the links
// and checks the `#N` issues (R-FACTORY-005).

import { maskCode } from "./markdown-code.ts";

/** The Dependencies that one Spec declares with `blocked-by`. */
export interface BlockedBy {
  /** The sibling Specs this Spec waits for, as 0-based indexes into the run's specs, in the order declared. */
  readonly specIndexes: readonly number[];
  /** The existing issues this Spec waits for, by number, in the order declared. Not checked here. */
  readonly issues: readonly number[];
}

/** One `<story>` block nested in a `<spec>` block. Its `specIndexes` are 0-based positions of sibling Stories. */
export interface Story {
  readonly title: string;
  readonly text: string;
  readonly blockedBy: BlockedBy;
}

/** One `<spec>` block that the specifier wrote. `text` holds no Story. */
export interface SpecBlock {
  readonly text: string;
  readonly blockedBy: BlockedBy;
  /** The Issue type that the tag names in its `type` attribute, or undefined when it has none. Not checked here. */
  readonly issueType?: string;
  readonly stories: readonly Story[];
}

const NONE: BlockedBy = { specIndexes: [], issues: [] };
const USAGE = 'write sibling positions and #N issues separated by spaces, such as <spec blocked-by="1 #42">';

/** Reads the tokens of one `blocked-by` value. `who` names the owner of the attribute in a problem. */
function readBlockedBy(declared: string, who: string): BlockedBy | string {
  // An empty list declares nothing, like a tag with no attribute.
  const tokens = declared.split(/\s+/).filter((token) => token !== "");
  const specIndexes: number[] = [];
  const issues: number[] = [];
  for (const token of tokens) {
    const reference = /^(#?)([1-9][0-9]*)$/.exec(token);
    if (reference === null) {
      return `${who} has a malformed blocked-by attribute: "${token}" is neither a position nor an #N issue; ${USAGE}`;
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

/** Reads the attributes of one `<spec>` tag: an optional `blocked-by` and an optional `type`, each once, in either order. Returns them, or a problem. */
function readAttributes(attributes: string, position: number): { blockedBy: BlockedBy; issueType?: string } | string {
  let blockedBy: BlockedBy = NONE;
  let issueType: string | undefined;
  const seen = new Set<string>();
  const pairs = /\s+([\w-]+)="([^"]*)"/y;
  let rest = attributes;
  while (rest.trim() !== "") {
    pairs.lastIndex = 0;
    const match = pairs.exec(rest);
    const name = match?.[1];
    if (match === null || name === undefined || (name !== "type" && name !== "blocked-by") || seen.has(name)) {
      return `spec ${position} has a malformed <spec> tag: the only attributes it may have are blocked-by and type, each once, such as <spec type="Bug" blocked-by="1">; ${USAGE}`;
    }
    seen.add(name);
    if (name === "type") {
      issueType = (match[2] ?? "").trim();
    } else {
      const read = readBlockedBy(match[2] ?? "", `spec ${position}`);
      if (typeof read === "string") return read;
      blockedBy = read;
    }
    rest = rest.slice(match[0].length);
  }
  return issueType === undefined ? { blockedBy } : { blockedBy, issueType };
}

/** Reads the attributes of one `<story>` tag: a `title`, and an optional `blocked-by`, in either order. Returns the Story's header, or a problem. */
function readStoryAttributes(attributes: string, who: string): { title: string; blockedBy: BlockedBy } | string {
  let title = "";
  let blockedBy: BlockedBy = NONE;
  const seen = new Set<string>();
  const pairs = /\s+([\w-]+)="([^"]*)"/y;
  let rest = attributes;
  while (rest.trim() !== "") {
    pairs.lastIndex = 0;
    const match = pairs.exec(rest);
    const name = match?.[1];
    if (match === null || name === undefined || (name !== "title" && name !== "blocked-by") || seen.has(name)) {
      return `${who} has a malformed <story> tag: it needs a title attribute and may have a blocked-by attribute, each once; ${USAGE}`;
    }
    seen.add(name);
    if (name === "title") {
      title = (match[2] ?? "").trim();
    } else {
      const read = readBlockedBy(match[2] ?? "", who);
      if (typeof read === "string") return read;
      blockedBy = read;
    }
    rest = rest.slice(match[0].length);
  }
  return { title, blockedBy };
}

/** Returns one cycle among the declared sibling links, as 0-based indexes, or undefined when there is none. */
function findCycle(edges: readonly (readonly number[])[]): number[] | undefined {
  const state = edges.map((): "new" | "open" | "done" => "new");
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

/**
 * Returns each bad sibling reference: a position out of range, a sibling that
 * waits for itself, or a cycle. Only Specs have one more rule: each extra Spec
 * already waits for the first, so the first can't wait for a sibling. A Story
 * may wait for any sibling Story.
 */
export function siblingProblems(items: readonly { readonly blockedBy: BlockedBy }[], kind: "spec" | "story"): string[] {
  const problems: string[] = [];
  const container = kind === "spec" ? "the output" : "the spec";
  const plural = kind === "spec" ? "specs" : "stories";
  const edges = items.map((item, index) => {
    const position = index + 1;
    return item.blockedBy.specIndexes.filter((target) => {
      if (target >= items.length) {
        problems.push(`${kind} ${position} names ${kind} ${target + 1} in blocked-by, but ${container} has only ${items.length} ${items.length === 1 ? kind : plural}`);
        return false;
      }
      if (target === index) {
        problems.push(`${kind} ${position} names itself in blocked-by; a ${kind} can't wait for itself`);
        return false;
      }
      if (kind === "spec" && index === 0) {
        problems.push(`spec 1 names spec ${target + 1} in blocked-by, which makes a cycle: each extra spec already waits for spec 1`);
        return false;
      }
      return true;
    });
  });
  const cycle = findCycle(edges);
  if (cycle !== undefined) {
    problems.push(`${plural} ${cycle.slice(0, -1).map((index) => index + 1).join(", ")} wait for each other in blocked-by (${cycle.map((index) => `${kind} ${index + 1}`).join(" → ")}); remove one of those links`);
  }
  return problems;
}

/** The `<story>` tag. A quoted attribute value may hold a `>`. */
const STORY = /<story((?:\s(?:"[^"]*"|[^>"])*)?)>([\s\S]*?)<\/story>/g;

/**
 * Cuts each `<story>` block out of one Spec's text. `masked` is the same text
 * with its Markdown code blanked, so a Spec can quote the tag. Returns the
 * Spec's text without its Stories, the Stories, and their problems.
 */
function cutStories(text: string, masked: string, position: number): { text: string; stories: Story[]; problems: string[] } {
  const problems: string[] = [];
  const stories: Story[] = [];
  let kept = "";
  let from = 0;
  for (const match of masked.matchAll(STORY)) {
    const who = `spec ${position} story ${stories.length + 1}`;
    const [whole, , body = ""] = match;
    const bodyStart = match.index + whole.length - body.length - "</story>".length;
    const header = readStoryAttributes(text.slice(match.index + "<story".length, bodyStart - ">".length), who);
    if (typeof header === "string") {
      problems.push(header);
    }
    stories.push({
      title: typeof header === "string" ? "" : header.title,
      text: text.slice(bodyStart, bodyStart + body.length).trim(),
      blockedBy: typeof header === "string" ? NONE : header.blockedBy,
    });
    kept += text.slice(from, match.index);
    from = match.index + whole.length;
  }
  return { text: (kept + text.slice(from)).trim(), stories, problems };
}

/**
 * Returns each `<spec>` block in the specifier's output, with its declared
 * Dependencies and its Stories, and the problems of the `blocked-by`
 * attributes and `<story>` tags. A problem names the Spec by its 1-based
 * position. A Spec's text holds none of its Stories.
 */
export function parseSpecBlocks(output: string): { blocks: SpecBlock[]; problems: string[] } {
  const problems: string[] = [];
  // A tag inside Markdown code is text that a Spec quotes, so the tags are
  // found in the masked output and the blocks are cut from the original.
  const masked = maskCode(output);
  const blocks = [...masked.matchAll(/<spec(\s[^>]*)?>([\s\S]*?)<\/spec>/g)].map((match, index): SpecBlock => {
    const [whole, , body = ""] = match;
    const tagEnd = match.index + whole.length - body.length - "</spec>".length;
    const attributes = output.slice(match.index + "<spec".length, tagEnd - ">".length);
    const header = readAttributes(attributes, index + 1);
    if (typeof header === "string") {
      problems.push(header);
    }
    const cut = cutStories(output.slice(tagEnd, tagEnd + body.length), masked.slice(tagEnd, tagEnd + body.length), index + 1);
    problems.push(...cut.problems);
    return typeof header === "string" ? { text: cut.text, blockedBy: NONE, stories: cut.stories } : { text: cut.text, ...header, stories: cut.stories };
  });
  return { blocks, problems: [...problems, ...siblingProblems(blocks, "spec")] };
}
