// The address job's message catalog, `address-review/messages.json`.

import { lazyMessages } from "../shared/messages.ts";

/** Renders the entries of `address-review/messages.json`, the text that the address job posts. The file loads on first use. */
export const addressMessage = lazyMessages(import.meta.url);
