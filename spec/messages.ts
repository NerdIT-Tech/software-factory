// The spec job's message catalog, `spec/messages.json`.

import { lazyMessages } from "../shared/messages.ts";

/** Renders the entries of `spec/messages.json`, the text that the spec job posts. The file loads on first use. */
export const specMessage = lazyMessages(import.meta.url);
