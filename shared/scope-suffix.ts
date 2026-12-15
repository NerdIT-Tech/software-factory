/** Returns `title` without its trailing ` (<scope>)` suffixes that name a known scope, and the scope of the last of them. */
export function stripScopeSuffixes(title: string, known: (scope: string) => boolean): { readonly title: string; readonly lastScope: string | undefined } {
  let stripped = title;
  let lastScope: string | undefined;
  for (;;) {
    const match = /^(.*\S) \(([^()]+)\)$/.exec(stripped);
    if (match?.[1] === undefined || match[2] === undefined || !known(match[2])) return { title: stripped, lastScope };
    lastScope ??= match[2];
    stripped = match[1];
  }
}
