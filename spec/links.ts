// Writes the Dependencies that a spec run produces. Only specApply calls it,
// and it only adds links (R-FACTORY-005).

import type { CloseReason, FactoryHost, LinkedIssue } from "../shared/host.ts";
import { blockerState } from "../shared/relationships.ts";

/**
 * One Dependency to add: `issue` waits for `blocker`. A declared link names an
 * existing `#N` issue that the specifier chose, so it's checked before it's written.
 */
export interface Link {
  readonly issue: number;
  readonly blocker: number;
  readonly declared: boolean;
}

const CLOSED_AS: Readonly<Record<CloseReason, string>> = {
  completed: "completed",
  not_planned: "not planned",
  duplicate: "a duplicate",
  other: "with no known reason",
};

/** Returns why a declared Blocker is skipped, or undefined when the link may be written. */
function skipReason(link: Link, blocker: LinkedIssue | undefined): string | undefined {
  if (link.blocker === link.issue) return "an issue can't wait for itself";
  if (blocker === undefined) return `#${link.blocker} doesn't exist`;
  switch (blockerState(blocker)) {
    case "open":
      return undefined;
    case "cleared":
      return `#${link.blocker} closed as completed, so it's already cleared`;
    case "broken":
      return `#${link.blocker} is a Broken dependency: it closed ${blocker.closeReason === "other" ? "" : "as "}${CLOSED_AS[blocker.closeReason ?? "other"]}`;
  }
}

/**
 * Adds each link that the issue doesn't already have, once. Returns one line
 * for each link that it skipped or failed to write, with the reason. A failed
 * read or write never throws: the Spec and the issues stay (R-FACTORY-005).
 */
export async function writeLinks(host: FactoryHost, links: readonly Link[]): Promise<string[]> {
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    const key = `${link.issue}<${link.blocker}`;
    if (seen.has(key)) continue;
    seen.add(key);
    try {
      const reason = link.declared ? skipReason(link, link.blocker === link.issue ? undefined : await host.issues.find(link.blocker)) : undefined;
      if (reason !== undefined) {
        notes.push(`#${link.issue} waits for #${link.blocker}: skipped, because ${reason}.`);
        continue;
      }
      const existing = await host.issues.blockedBy(link.issue);
      if (existing.some((blocker) => blocker.state !== "unreadable" && blocker.number === link.blocker)) continue;
      await host.issues.addBlockedBy(link.issue, link.blocker);
    } catch (error) {
      notes.push(`#${link.issue} waits for #${link.blocker}: failed to write: ${error instanceof Error ? error.message : String(error)}.`);
    }
  }
  return notes;
}
