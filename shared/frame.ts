// The protection for text that the factory frames as data inside a tag.
//
// The factory puts text from people and agents inside a tag, so the agent reads
// it as data and not as instructions. Text that holds its own tag could end the
// frame early, start a frame, or fake another one. escapeFrameTags neutralizes
// those tags. Every formatter that frames outside text calls it on each field
// that it didn't write, after it cuts the field to length.
//
// Two other places pass GitHub text to an agent without a frame, and neither
// needs this protection:
//
// - `related-issues.md` (`spec/related-issues.ts`) holds titles only. Each title
//   goes through `JSON.stringify`, which escapes quotes and line breaks, so a
//   title can't leave its quoted string or start a new line. The file has no
//   frame tag to close.
// - The addresser's `findings.md` (`address-review/actionable.ts`) holds the
//   findings text that the reviewer wrote and the factory parsed. The file is
//   one whole input and has no frame tag to close. A frame for it needs a change
//   to `prompts/addresser.md`, which is a breaking change.

/** The name of each frame tag that a formatter writes. A frame that someone adds later goes in this list. */
const FRAME_TAGS = ["issue", "parent", "pull_request_data"] as const;

/** A `<` that starts a tag of a frame: optional space, an optional `/`, optional space, a frame tag name, and then a character that can't continue a name or the end of the text. */
const FRAME_TAG = new RegExp(`<(?=\\s*/?\\s*(?:${FRAME_TAGS.join("|")})(?![A-Za-z0-9_]))`, "gi");

/**
 * Returns `text` with the `<` of each frame tag replaced by `&lt;`, so the text
 * can't end a frame, start one, or fake another. It changes no other character.
 */
export function escapeFrameTags(text: string): string {
  return text.replace(FRAME_TAG, "&lt;");
}
