// The usage-limit reset time as the limit comments spell it. The spec flow and the
// implement flow write it, and the wake job reads it back, so the format lives here.

/** Writes `time` in UTC as `2023-11-14 22:13 UTC`. RESET_TIME reads it back. */
export function utc(time: Date): string {
  return `${time.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** The sentence that a limit comment ends with when the CLI named a time that the factory could read. Captures the time without its zone. */
export const RESET_TIME = /The limit resets at (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) UTC\./;
