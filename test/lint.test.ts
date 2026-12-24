// The lint configuration must keep catching the mistakes that it exists for.
// Each case lints a sample through ESLint's API and checks which rules report
// it. A sample is a string that stands in for the text of a real file, because
// the type-aware rules only check files that tsconfig.json includes. No sample
// is on disk, so `npm run lint` never reads one.

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const eslint = new ESLint({ cwd: root });

/** Files whose text a sample replaces, one for each kind of code. */
const SOURCE = "cli.ts";
const TEST = "test/cli.test.ts";
const TEST_HELPER = "test/fake-host.ts";
const COLOCATED_TEST = "shared/issue.test.ts";
const CONFIG_TEST = ".factory/config.test.ts";

const ASYNC_WITHOUT_AWAIT = "export async function read(): Promise<number> {\n  return 1;\n}\n";

/** Lints `sample` as the text of `file`, and returns the rule that each finding names. */
async function lint(file: string, sample: string): Promise<(string | null)[]> {
  const results = await eslint.lintText(sample, { filePath: join(root, file) });
  return results.flatMap(({ messages }) => messages.map(({ ruleId, message }) => ruleId ?? message));
}

describe("the lint configuration", () => {
  it("reports a floating promise in source code", async () => {
    assert.deepEqual(await lint(SOURCE, "Promise.resolve(1);\n"), ["@typescript-eslint/no-floating-promises"]);
  });

  it("reports a floating promise inside a node:test callback", async () => {
    const sample = `import { it } from "node:test";\nit("runs", () => {\n  Promise.resolve(1);\n});\n`;
    assert.deepEqual(await lint(TEST, sample), ["@typescript-eslint/no-floating-promises"]);
  });

  it("allows a top-level describe() or it() call from node:test", async () => {
    const sample = `import { describe, it, test } from "node:test";\ndescribe("a suite", () => {\n  it("runs", () => undefined);\n});\nit("runs", () => undefined);\ntest("runs", () => undefined);\n`;
    assert.deepEqual(await lint(TEST, sample), []);
  });

  it("allows a skipped, focused, or planned test from node:test", async () => {
    const sample = `import { describe, it } from "node:test";\nit.skip("runs", () => undefined);\nit.only("runs", () => undefined);\nit.todo("runs");\ndescribe.skip("a suite", () => undefined);\n`;
    assert.deepEqual(await lint(TEST, sample), []);
  });

  it("reports a floating call to a local function that shares a node:test name", async () => {
    const sample = `function test(): Promise<void> {\n  return Promise.resolve();\n}\ntest();\n`;
    assert.deepEqual(await lint(TEST, sample), ["@typescript-eslint/no-floating-promises"]);
  });

  it("allows a number in a template", async () => {
    assert.deepEqual(await lint(SOURCE, "export const text = (count: number) => `${count} files`;\n"), []);
  });

  it("reports an object in a template", async () => {
    assert.deepEqual(await lint(SOURCE, "export const text = (value: { id: number }) => `${value}`;\n"), [
      "@typescript-eslint/no-base-to-string",
      "@typescript-eslint/restrict-template-expressions",
    ]);
  });

  it("reports any other type that the preset keeps out of a template", async () => {
    for (const type of ["any", "boolean", "null", "RegExp", "undefined"]) {
      const reported = await lint(SOURCE, `export const text = (value: ${type}) => \`\${value}\`;\n`);
      assert.ok(reported.includes("@typescript-eslint/restrict-template-expressions"), type);
    }
  });

  it("reports an async function with no await in source code", async () => {
    assert.deepEqual(await lint(SOURCE, ASYNC_WITHOUT_AWAIT), ["@typescript-eslint/require-await"]);
  });

  it("allows an async function with no await in test code", async () => {
    for (const file of [TEST, TEST_HELPER, COLOCATED_TEST, CONFIG_TEST]) {
      assert.deepEqual(await lint(file, ASYNC_WITHOUT_AWAIT), [], file);
    }
  });
});
