// Recognizes a run that stopped because the account hit a usage limit. Such a
// run spent no attempt: the factory parks the issue and tries again later.
//
// A pattern matches only a line that starts with the CLI's message, with an
// optional reason tag in front. A loose pattern, or one that matches inside a
// line, would also match an agent that quotes the message or reports on this
// SDK's own HTTP handling, and a false match would park an issue for hours
// without spending an attempt.

// The messages below come from the usage-limit text in the program file of
// Claude Code CLI version 2.1.337, the version that `package.json` pins. The
// CLI builds the limit messages as `You've hit your <limit name>` and adds
// model names over time, so the pattern matches a short name and not a list.
// If the CLI rewords the messages, a real limit reads as a failure, so re-check
// these patterns against the CLI output when you upgrade it.

const START = String.raw`^[ \t]*(?:<reason>[ \t]*)?(?:error:[ \t]*)?`;
const MESSAGES: readonly string[] = [
  String.raw`(?:claude ai )?usage limit reached`,
  String.raw`\d+-hour limit reached`,
  String.raw`you(?:'|\u2019)ve (?:hit|reached) your (?:[\w-]+ ){0,3}limit`,
  String.raw`you(?:'|\u2019)re out of (?:extra usage|usage credits)`,
  String.raw`your org(?:anization)? is out of usage`,
  String.raw`credit balance is too low`,
];
const PATTERNS: readonly RegExp[] = MESSAGES.map((message) => new RegExp(START + message, "im"));

/** Reports whether `text` has a line that starts with a usage-limit message. */
export function isUsageLimit(text: string): boolean {
  return PATTERNS.some((pattern) => pattern.test(text));
}

/** Matches a line that starts with the message that names its reset time as epoch seconds after a `|`. */
const RESET_LINE = new RegExp(`${START}(?:claude ai )?usage limit reached\\|(\\d+)`, "im");

/**
 * Returns the reset time of the first line that starts with a usage-limit
 * message and names a time as `|<epoch seconds>`. Returns `undefined` when no
 * such line exists. The message may name a time in other forms, which this
 * function doesn't read, so it never guesses.
 */
export function usageLimitReset(text: string): Date | undefined {
  const seconds = RESET_LINE.exec(text)?.[1];
  if (seconds === undefined) return undefined;
  const time = new Date(Number(seconds) * 1000);
  return Number.isNaN(time.getTime()) ? undefined : time;
}
