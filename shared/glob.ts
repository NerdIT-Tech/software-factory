// A small path matcher for protected-path entries.
//
//   *     matches any characters within one path segment
//   **    matches any characters across segments ("a/**" matches "a/b/c")
//   ?     matches one character within a segment
//   dir/  an entry that ends with "/" matches every path under dir
//
// Each wildcard also matches a newline. Anything else matches the exact path.

function escape(text: string): string {
  return text.replace(/[.+^${}()|[\]\\]/g, "\\$&");
}

/** Returns a regular expression for one glob entry. */
export function globToRegExp(entry: string): RegExp {
  const pattern = entry.endsWith("/") ? `${entry}**` : entry;
  let source = "";
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern.charAt(index);
    if (char === "*") {
      if (pattern.charAt(index + 1) === "*") {
        index += 1;
        if (pattern.charAt(index + 1) === "/") {
          index += 1;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += "[^/]*";
      }
    } else if (char === "?") {
      source += "[^/]";
    } else {
      source += escape(char);
    }
  }
  // With the "s" flag, the "." that stands for "**" also matches a newline.
  return new RegExp(`^${source}$`, "s");
}

/** Reports whether a repository-relative path matches a glob entry. */
export function matchesGlob(path: string, entry: string): boolean {
  return globToRegExp(entry).test(path);
}

/** Reports whether a path matches any of the entries. */
export function matchesAny(path: string, entries: readonly string[]): boolean {
  return entries.some((entry) => matchesGlob(path, entry));
}
