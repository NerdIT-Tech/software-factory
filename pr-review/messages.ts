// The review job's message catalog, `pr-review/messages.json`.

import { lazyMessages } from "../shared/messages.ts";

/** Renders the entries of `pr-review/messages.json`, the text that the review job posts. The file loads on first use. */
export const reviewMessage = lazyMessages(import.meta.url);
