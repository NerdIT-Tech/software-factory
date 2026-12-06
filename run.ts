// The command-line entry point that every factory workflow job runs:
//
//   tsx .sandcastle/run.ts <job>
//
// The job table lives in cli.ts, which the `software-factory` command shares.
//
// Keep this file, even though it only delegates to `main`: the workflows invoke
// `run.ts` by path, and agents can't edit `.github/workflows/`.

import { main } from "./cli.ts";

await main(process.argv.slice(2));
