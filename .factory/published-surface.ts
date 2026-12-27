// What this repository publishes, listed once, and the door rule that reads
// the list (R-FACTORY-002). The door rule and the two prompt texts in
// `promptContext` (`door` and `breaking`) are all built from `PUBLISHED_SURFACE`,
// so they can't drift apart (R-FACTORY-001 keeps this in `.factory/`).
//
// A pull request is one-way when it changes any part of the surface. The list
// has two kinds of entry:
//
//   - a path: any edit to it changes the surface, because code can't tell a
//     typo fix in a prompt from a changed instruction;
//   - compared exports: only a change in their declared shape changes the
//     surface, so a comment or a refactor behind them stays two-way.
//
// The rule never runs code from the pull request: it only compiles type
// declarations from the sources, and door rules run in a job that holds a
// GitHub token.

import { Extractor, ExtractorConfig } from "@microsoft/api-extractor";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, posix } from "node:path";
import ts from "typescript";
import type { DoorRule, RevisionReader } from "../contract.ts";

type SurfaceEntry =
  /** A path that any edit changes. A trailing `/` means every path under that directory. */
  | { readonly kind: "path"; readonly path: string }
  /** Exports that only a change in shape changes. `"*"` means everything that `file` exports, with the types that those exports reach. */
  | { readonly kind: "exports"; readonly file: string; readonly names: "*" | readonly string[]; readonly label: string };

/** The published surface, listed once. A compared name that its file no longer exports fails the check, which counts as one-way. */
export const PUBLISHED_SURFACE: readonly SurfaceEntry[] = [
  { kind: "path", path: "contract.ts" },
  { kind: "path", path: "bin/" },
  { kind: "path", path: "package.json" },
  { kind: "path", path: "prompts/" },
  { kind: "path", path: "skills/" },
  { kind: "path", path: ".claude-plugin/" },
  { kind: "exports", file: "contract.ts", names: "*", label: "the exports of `contract.ts` and the types that they reach" },
  { kind: "exports", file: "testing.ts", names: "*", label: "the exports of `testing.ts` and the types that they reach" },
  {
    kind: "exports",
    file: "shared/manifest.ts",
    names: ["MANIFEST", "SHARED_ENV", "SHARED_RUNNER"],
    label: "`MANIFEST`, `SHARED_ENV`, and `SHARED_RUNNER` in `shared/manifest.ts`",
  },
  {
    kind: "exports",
    file: "shared/load-config.ts",
    names: ["CONFIG_PATH"],
    label: "`CONFIG_PATH` in `shared/load-config.ts`",
  },
];

const labelOf = (entry: SurfaceEntry): string => (entry.kind === "path" ? `\`${entry.path}\`` : entry.label);

/** Every entry of the list, as the prompt texts name it. */
export const surfaceLabels = (): string[] => PUBLISHED_SURFACE.map(labelOf);

const pathMatches = (entry: SurfaceEntry, path: string): boolean => entry.kind === "path" && (entry.path.endsWith("/") ? path.startsWith(entry.path) : path === entry.path);

/** The text for `promptContext.door`: what makes a pull request one-way. */
export const doorText = (): string =>
  `A change to the published surface (${surfaceLabels().join("; ")}) is one-way, because adopting repositories pin a release tag and read it. A change to a protected path in the human-review tier is also one-way.`;

/** The text for `promptContext.breaking`: what counts as a breaking change. A compatible addition is one-way but not breaking. */
export const breakingText = (): string =>
  `A change to the published surface (${surfaceLabels().join("; ")}) changes what adopting repositories see. Only a removal, a rename, or an incompatible change is breaking; a compatible addition is not.`;

/** The check couldn't decide: the sources don't compile, or they import a file in `node_modules`. The rule counts this as one-way. */
class CheckFailed extends Error {}

/** The module that re-exports the compared exports, so one compilation sees them all. */
const ENTRY_FILE = "published-surface-entry.ts";

function entrySource(): string {
  return PUBLISHED_SURFACE.flatMap((entry) => {
    if (entry.kind !== "exports") return [];
    const names = entry.names === "*" ? "*" : `{ ${entry.names.join(", ")} }`;
    return [`export ${names} from "./${entry.file}";`];
  }).join("\n");
}

/** Writes the entry module and every source file that it reaches, read through `reader`, into `dir`. */
async function writeSources(reader: RevisionReader, dir: string): Promise<string[]> {
  const entry = entrySource();
  writeFileSync(join(dir, ENTRY_FILE), entry);
  const written = new Set<string>([ENTRY_FILE]);
  const queue = ts.preProcessFile(entry, true, true).importedFiles.map((imported) => posix.normalize(imported.fileName));
  for (let path = queue.pop(); path !== undefined; path = queue.pop()) {
    if (written.has(path) || path.startsWith("..")) continue;
    if (path.split("/").includes("node_modules")) throw new CheckFailed(`a source imports a file in node_modules: ${path}`);
    written.add(path);
    const text = await reader.readFile(path);
    if (text === undefined) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    for (const imported of ts.preProcessFile(text, true, true).importedFiles) {
      if (imported.fileName.startsWith(".")) queue.push(posix.normalize(posix.join(posix.dirname(path), imported.fileName)));
    }
  }
  return [...written];
}

/** Compiles type declarations for the files in `dir` into `outDir` with the base's compiler settings, and fails on any error. */
function emitDeclarations(dir: string, files: readonly string[], outDir: string, tsconfig: string): string {
  const parsed = ts.parseJsonConfigFileContent({ ...(ts.parseConfigFileTextToJson("tsconfig.json", tsconfig).config as object), include: undefined, files }, ts.sys, dir);
  const program = ts.createProgram(parsed.fileNames, {
    ...parsed.options,
    noEmit: false,
    declaration: true,
    emitDeclarationOnly: true,
    rewriteRelativeImportExtensions: true,
    outDir,
  });
  const errors = ts.getPreEmitDiagnostics(program).filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error);
  if (errors.length > 0) {
    const first = errors[0] as ts.Diagnostic;
    throw new CheckFailed(`the code doesn't compile: ${ts.flattenDiagnosticMessageText(first.messageText, " ")}`);
  }
  program.emit(undefined, undefined, undefined, true);
  return join(outDir, ENTRY_FILE.replace(/\.ts$/, ".d.ts"));
}

/** The declarations of every compared export, and the types that they reach, by name, without comments. */
async function declarationsAt(reader: RevisionReader, tsconfig: string): Promise<Map<string, string>> {
  const dir = mkdtempSync(join(tmpdir(), "published-surface-"));
  // The revision's files go in their own directory, beside the link to the job's
  // dependencies, so that no path in a pull request can write through the link.
  const sources = join(dir, "sources");
  try {
    mkdirSync(sources);
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "published-surface", version: "0.0.0", type: "module" }));
    // The base's dependencies, so a type from a package resolves.
    symlinkSync(join(process.cwd(), "node_modules"), join(dir, "node_modules"), "dir");
    const files = await writeSources(reader, sources);
    const entry = emitDeclarations(sources, files, join(dir, "out"), tsconfig);
    const rollup = join(dir, "rollup.d.ts");
    const config = ExtractorConfig.prepare({
      configObject: {
        projectFolder: dir,
        mainEntryPointFilePath: entry,
        compiler: { overrideTsconfig: { compilerOptions: { skipLibCheck: true, types: ["node"], module: "NodeNext", moduleResolution: "NodeNext", target: "ES2022", lib: ["ES2023"] } } },
        apiReport: { enabled: false },
        docModel: { enabled: false },
        dtsRollup: { enabled: true, untrimmedFilePath: rollup },
        tsdocMetadata: { enabled: false },
      },
      configObjectFullPath: join(dir, "api-extractor.json"),
      packageJsonFullPath: join(dir, "package.json"),
    });
    const result = Extractor.invoke(config, { localBuild: true, messageCallback: (message) => void (message.handled = true) });
    if (!result.succeeded) throw new Error("API Extractor failed");
    return declarationsByName(readFileSync(rollup, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** Splits a declaration file into its statements by declared name, and prints each without comments. Declarations that share a name, such as overloads, are joined. */
function declarationsByName(source: string): Map<string, string> {
  const file = ts.createSourceFile("rollup.d.ts", source, ts.ScriptTarget.Latest, true);
  const printer = ts.createPrinter({ removeComments: true });
  const byName = new Map<string, string>();
  for (const statement of file.statements) {
    const names = ts.isVariableStatement(statement)
      ? statement.declarationList.declarations.map((declaration) => declaration.name.getText(file))
      : [(statement as { name?: ts.Node }).name?.getText(file) ?? statement.getText(file)];
    const text = printer.printNode(ts.EmitHint.Unspecified, statement, file);
    for (const name of names) byName.set(name, [byName.get(name), text].filter((part) => part !== undefined).join("\n"));
  }
  return byName;
}

/** The names of the declarations that differ between two revisions. */
async function changedDeclarations(base: RevisionReader, head: RevisionReader): Promise<string[]> {
  const tsconfig = await base.readFile("tsconfig.json");
  if (tsconfig === undefined) throw new Error("the base has no tsconfig.json");
  const before = await declarationsAt(base, tsconfig);
  const after = await declarationsAt(head, tsconfig);
  return [...new Set([...before.keys(), ...after.keys()])].filter((name) => before.get(name) !== after.get(name)).sort();
}

/**
 * Answers one-way when a pull request changes any part of `PUBLISHED_SURFACE`.
 * A check that fails, including head code that doesn't compile, also answers
 * one-way, because an unknown is not safe. A reader that throws propagates, and
 * `ruleReasons` in `pr-review/door.ts` counts it as one-way.
 */
export const publishedSurface: DoorRule = async ({ base, head, paths }) => {
  const touched = paths.find((path) => PUBLISHED_SURFACE.some((entry) => pathMatches(entry, path)));
  if (touched !== undefined) return { door: "one-way", reason: `it changes the published surface in ${touched}` };
  try {
    const changed = await changedDeclarations(base, head);
    return changed.length === 0 ? undefined : { door: "one-way", reason: `it changes the published surface: ${changed.join(", ")}` };
  } catch (error) {
    if (!(error instanceof CheckFailed)) throw error;
    return { door: "one-way", reason: `the published-surface check failed (${error.message}), so the change counts as one-way until a person looks` };
  }
};
