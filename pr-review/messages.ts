// The review job's message catalog, `pr-review/messages.json`.

import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadMessages, type Message } from "../shared/messages.ts";

/** Renders the entries of `pr-review/messages.json`, the text that the review job posts. The file loads on first use. */
export const reviewMessage: Message = (() => {
  let message: Message | undefined;
  return (key, values) => (message ??= loadMessages(join(dirname(fileURLToPath(import.meta.url)), "messages.json")))(key, values);
})();
