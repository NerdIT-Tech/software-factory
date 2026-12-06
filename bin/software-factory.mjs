#!/usr/bin/env node
// The `software-factory <job>` command. It runs the same jobs as
// `tsx .sandcastle/run.ts <job>` from the same table in cli.ts.
//
// The base ships as TypeScript with no build step, so this launcher registers
// tsx, which it resolves from the base's own dependencies, and then loads
// cli.ts. The launcher stays JavaScript so that `node` can start it from any
// directory.

import { register } from "tsx/esm/api";

register();
const { main } = await import("../cli.ts");
await main(process.argv.slice(2));
