// Tests the assign-id command on a fixture tree (R-FACTORY-007).

import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { assignAdrId, fillPlaceholder, planAssignment } from "./assign-adr-id.ts";

let root: string;

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "adr-assign-"));
  write("docs/adrs/0001-first.md", "---\nid: R-FACTORY-001\n---\n");
  write("docs/adrs/0006-sixth.md", "---\nid: R-FACTORY-006\n---\nSee R-FACTORY-001.\n");
  write("docs/adrs/NNNN-draft.md", "---\nid: R-FACTORY-NNN\n---\n# Draft\n");
  write("shared/code.ts", "// Follows R-FACTORY-NNN and R-FACTORY-006.\n");
  write("docs/plan.md", "Read docs/adrs/NNNN-draft.md. Leave NNN, NNNNN, and NNNN-other.md alone.\n");
  write("skills/writing-standard/references/forms.md", "Draft with the `R-FACTORY-NNN` placeholder and a `NNNN-` file name.\n");
  write("node_modules/dep/index.js", "R-FACTORY-NNN\n");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("npm run adr:assign (R-FACTORY-007)", () => {
  it("gives the next free id to the id, the file name, and every citation", () => {
    const assignment = assignAdrId(root);

    assert.deepEqual(assignment, { id: "R-FACTORY-007", fileName: "0007-draft.md" });
    assert.ok(!existsSync(join(root, "docs/adrs/NNNN-draft.md")));
    assert.equal(read("docs/adrs/0007-draft.md"), "---\nid: R-FACTORY-007\n---\n# Draft\n");
    assert.equal(read("shared/code.ts"), "// Follows R-FACTORY-007 and R-FACTORY-006.\n");
    assert.equal(read("docs/plan.md"), "Read docs/adrs/0007-draft.md. Leave NNN, NNNNN, and NNNN-other.md alone.\n");
  });

  it("leaves other text and dependencies alone", () => {
    assignAdrId(root);

    assert.equal(read("docs/adrs/0006-sixth.md"), "---\nid: R-FACTORY-006\n---\nSee R-FACTORY-001.\n");
    assert.equal(read("node_modules/dep/index.js"), "R-FACTORY-NNN\n");
    assert.equal(read("skills/writing-standard/references/forms.md"), "Draft with the `R-FACTORY-NNN` placeholder and a `NNNN-` file name.\n");
  });

  it("skips a number that a retired ADR file holds, so no id is reused", () => {
    write("docs/adrs/0009-retired.md", "---\nid: R-FACTORY-009\nstatus: deprecated\n---\n");

    assert.equal(assignAdrId(root).id, "R-FACTORY-010");
  });

  it("refuses when no three-digit id is left", () => {
    write("docs/adrs/0999-last.md", "---\nid: R-FACTORY-999\n---\n");

    assert.throws(() => assignAdrId(root), /No free id/);
  });

  it("refuses when there is no draft or more than one", () => {
    write("docs/adrs/NNNN-second.md", "---\nid: R-FACTORY-NNN\n---\n");
    assert.throws(() => assignAdrId(root), /exactly one draft/);

    rmSync(join(root, "docs/adrs/NNNN-second.md"));
    rmSync(join(root, "docs/adrs/NNNN-draft.md"));
    assert.throws(() => assignAdrId(root), /exactly one draft/);
  });

  it("plans without changing the tree, so a failed pull request update leaves the draft for a rerun", () => {
    assert.equal(planAssignment(root).id, "R-FACTORY-007");
    assert.ok(existsSync(join(root, "docs/adrs/NNNN-draft.md")));
    assert.equal(read("shared/code.ts"), "// Follows R-FACTORY-NNN and R-FACTORY-006.\n");
  });

  it("fills the placeholder in a pull request title and body", () => {
    const assignment = { id: "R-FACTORY-007", fileName: "0007-draft.md", draft: "NNNN-draft.md" };

    assert.equal(fillPlaceholder("feat(docs): add R-FACTORY-NNN", assignment), "feat(docs): add R-FACTORY-007");
    assert.equal(fillPlaceholder("See NNNN-draft.md and NNNN-other.md.", assignment), "See 0007-draft.md and NNNN-other.md.");
  });
});
