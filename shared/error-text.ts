/** Returns the message of a caught value, which can be anything that code threw. */
export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
