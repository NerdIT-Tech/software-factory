// Keeps a CODEOWNERS file in step with the human-review tier. Branch
// protection can require an owner's approval only for paths that have their
// own rule, so each human-review entry needs one, and a rule that no entry
// asks for means the two lists have drifted apart.
//
// A tier entry is relative to the repository root, so its CODEOWNERS pattern
// is the same text anchored with a leading "/": "docs/" becomes "/docs/" and
// "src/*/version.txt" becomes "/src/*/version.txt". Without the slash, a
// pattern such as "README.md" would match that name at any depth. The fallback
// rule "*" matches everything, so it proves nothing and is ignored.

export interface OwnerRule {
  /** The pattern as the file spells it, for example "/.github/". */
  readonly pattern: string;
  readonly owners: readonly string[];
}

export interface OwnershipDrift {
  /** Human-review entries that no rule with an owner matches. */
  readonly unowned: readonly string[];
  /** Rule patterns that match no human-review entry. */
  readonly orphaned: readonly string[];
}

/** Returns the CODEOWNERS pattern for a tier entry. */
export function codeownersPattern(entry: string): string {
  return `/${entry.replace(/^\/+/, "")}`;
}

/** Returns the rules in `source`, without comments, blank lines, or the fallback rule. */
export function ownerRules(source: string): OwnerRule[] {
  return source.split("\n").flatMap((raw) => {
    const [pattern, ...owners] = raw.replace(/(?:^|\s)#.*$/, "").trim().split(/\s+/);
    return pattern === undefined || pattern === "" || pattern === "*" ? [] : [{ pattern, owners }];
  });
}

/** Compares a CODEOWNERS file with the human-review entries, in both directions. */
export function ownershipDrift(source: string, entries: readonly string[]): OwnershipDrift {
  const rules = ownerRules(source);
  const wanted = new Set(entries.map(codeownersPattern));
  return {
    unowned: entries.filter((entry) => !rules.some((rule) => rule.pattern === codeownersPattern(entry) && rule.owners.length > 0)),
    orphaned: rules.filter((rule) => !wanted.has(rule.pattern)).map((rule) => rule.pattern),
  };
}
