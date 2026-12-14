// Finds the Markdown code in the specifier's output, so that a Spec can quote
// the `<spec>` tag without the parser reading it as one (#70).

/**
 * Returns `text` with the content of each code block and code span replaced
 * by spaces. Line breaks and every other character keep their positions, so
 * an index into the result is an index into `text`.
 *
 * A code block is a fenced block that a matching fence closes. A code span is
 * a run of backticks that a run of the same length closes on the same line.
 * An unclosed fence or backtick run is text, so it can never hide a real tag.
 */
export function maskCode(text: string): string {
  const lines = text.split("\n");
  const masked: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index] ?? "";
    const open = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    const end = open === undefined || open === null ? -1 : closingFence(lines, index + 1, open[1] ?? "");
    if (end === -1) {
      masked.push(maskSpans(line));
      continue;
    }
    for (let inner = index; inner <= end; inner++) masked.push(blank(lines[inner] ?? ""));
    index = end;
  }
  return masked.join("\n");
}

/** The index of the line that closes a fence opened with `fence`, or -1. */
function closingFence(lines: readonly string[], from: number, fence: string): number {
  const close = new RegExp(`^ {0,3}${fence[0] === "`" ? "`" : "~"}{${fence.length},}\\s*$`);
  for (let index = from; index < lines.length; index++) {
    if (close.test(lines[index] ?? "")) return index;
  }
  return -1;
}

function maskSpans(line: string): string {
  let result = "";
  let position = 0;
  while (position < line.length) {
    const open = /`+/g;
    open.lastIndex = position;
    const start = open.exec(line);
    if (start === null) break;
    const ticks = start[0];
    const close = new RegExp(`(?<!\`)${ticks}(?!\`)`, "g");
    close.lastIndex = start.index + ticks.length;
    const finish = close.exec(line);
    if (finish === null) {
      result += line.slice(position, start.index + ticks.length);
      position = start.index + ticks.length;
      continue;
    }
    const after = finish.index + ticks.length;
    result += line.slice(position, start.index) + blank(line.slice(start.index, after));
    position = after;
  }
  return result + line.slice(position);
}

function blank(text: string): string {
  return " ".repeat(text.length);
}
