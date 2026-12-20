// The hidden marker comment that the shadow Rung's records share (R-FACTORY-008):
// one HTML comment that renders no text, with a versioned prefix and a JSON payload.

/** Returns the comment body for a payload: an HTML comment that renders no text. */
export function writeMarker(prefix: string, payload: unknown): string {
  // Escaping ">" keeps "-->" out of the payload, so nothing can close the comment early.
  return `${prefix}${JSON.stringify(payload).replaceAll(">", "\\u003e")} -->`;
}

/** Returns the parsed JSON payload of a marker comment, or undefined when the body doesn't hold the prefix, the suffix, and valid JSON. */
export function readMarker(prefix: string, body: string): unknown {
  const suffix = " -->";
  const text = body.trim();
  if (!text.startsWith(prefix) || !text.endsWith(suffix)) return undefined;
  try {
    return JSON.parse(text.slice(prefix.length, text.length - suffix.length));
  } catch {
    return undefined;
  }
}
