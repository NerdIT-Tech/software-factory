// The spec check for Stories (#70), through the Spec parser and specProblems.
// Each test supplies its own Story template, so none reads `story.md`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeHost } from "../test/fake-host.ts";
import { fixtureConfig as config } from "../test/fixture-config.ts";
import { parseSpecBlocks, type Story } from "./blocked-by.ts";
import { specProblems } from "./spec-output.ts";
import type { SpecTemplate } from "./spec-template.ts";

const FULL = ["Problem statement", "Solution", "User stories", "Implementation decisions", "Testing decisions", "Files", "Acceptance criteria", "Out of scope"];

const STORY_TEMPLATE: SpecTemplate = { name: "story", text: "", required: ["User story", "Acceptance criteria"] };

/** A Parent with no "Acceptance criteria" section: the Story template defines that heading. */
const PARENT = `## Problem statement
Too big for one pull request.

## Solution
Split it.

## User stories
1. As a user, I want a fast widget, so that I wait less.

## Implementation decisions
- Cache the result.

## Testing decisions
- Test the public call.

## Files
- pkg/widget/main.txt
- tests/widget/main.test

## Out of scope
- Nothing else.
`;

const FINALS = "- [ ] `make check` passes.\n- [ ] The `ci` workflow passes for `widget`.";

function storyText(criteria = `- [ ] It works.\n${FINALS}`): string {
  return `## User story\nAs a user, I want it, so that I win.\n\n## Acceptance criteria\n${criteria}`;
}

function story(title: string, blockedBy: readonly number[] = [], text = storyText()): Story {
  return { title, text, blockedBy: { specIndexes: blockedBy, issues: [] } };
}

const TWO = [story("First"), story("Second")];

/** The default branch, which already has the `widget` component. */
function base() {
  const host = new FakeHost();
  host.baseTree = { "pkg/widget/main.txt": "v1" };
  return host.git.revision("HEAD");
}

async function check(stories: readonly Story[], options: { parent?: string; spec?: string; required?: readonly string[] } = {}): Promise<string[]> {
  return specProblems(options.spec ?? PARENT, options.required ?? FULL, config, base(), {
    stories,
    template: STORY_TEMPLATE,
    parent: options.parent ?? "full",
  });
}

describe("the Story output form", () => {
  const output = `<specs>
<spec>
${PARENT}
<story title="First">
${storyText()}
</story>
<story title="Second" blocked-by="1 #42">
${storyText()}
</story>
</spec>
</specs>`;

  it("nests Stories in a Spec, and takes them out of the Spec's text", () => {
    const { blocks, problems } = parseSpecBlocks(output);
    assert.deepEqual(problems, []);
    assert.equal(blocks.length, 1);
    assert.doesNotMatch(blocks[0]?.text ?? "", /<\/?story|User story/);
    assert.match(blocks[0]?.text ?? "", /## Out of scope/);
    assert.deepEqual(
      blocks[0]?.stories.map((entry) => [entry.title, entry.blockedBy]),
      [
        ["First", { specIndexes: [], issues: [] }],
        ["Second", { specIndexes: [0], issues: [42] }],
      ],
    );
    assert.equal(blocks[0]?.stories[0]?.text, storyText());
  });

  it("gives a Spec with no Story an empty list", () => {
    assert.deepEqual(parseSpecBlocks(`<specs><spec>\n${PARENT}\n</spec></specs>`).blocks[0]?.stories, []);
  });
});

describe("the spec check for Stories", () => {
  it("passes a Spec with no Story", async () => {
    assert.deepEqual(await check([], { required: FULL.filter((heading) => heading !== "Acceptance criteria"), spec: PARENT }), []);
  });

  it("passes a Spec with two Stories", async () => {
    assert.deepEqual(await check(TWO), []);
  });

  it("fails a Spec with exactly one Story", async () => {
    assert.deepEqual(await check([story("Only")]), ["a spec has no Story or at least two, but this one has 1"]);
  });

  it("fails a Story on a template other than full", async () => {
    assert.deepEqual(await check(TWO, { parent: "bug" }), ["only a spec on the full template may have Stories, but this one uses the bug template"]);
  });

  it("fails an empty title", async () => {
    assert.deepEqual(await check([story("First"), story("")]), ["story 2 has an empty title"]);
  });

  it("fails a duplicate title", async () => {
    assert.deepEqual(await check([story("Same"), story("Same")]), ['story 2 repeats the title of story 1: "Same"']);
  });

  it("fails a sibling position out of range", async () => {
    assert.deepEqual(await check([story("First"), story("Second", [2])]), ["story 2 names story 3 in blocked-by, but the spec has only 2 stories"]);
  });

  it("fails a Story that blocks itself", async () => {
    assert.deepEqual(await check([story("First"), story("Second", [1])]), ["story 2 names itself in blocked-by; a story can't wait for itself"]);
  });

  it("fails a cycle between Stories", async () => {
    assert.deepEqual(await check([story("First", [1]), story("Second", [0])]), ["stories 1, 2 wait for each other in blocked-by (story 1 → story 2 → story 1); remove one of those links"]);
  });

  it("fails a Story that lacks a heading of the Story template", async () => {
    const bare = storyText().replace("## User story\nAs a user, I want it, so that I win.\n\n", "");
    assert.deepEqual(await check([story("First"), story("Second", [], bare)]), ['story 2: missing the "## User story" section']);
  });

  it("fails a Story whose acceptance criteria don't end with the final criteria of the Parent's scope", async () => {
    const wrong = storyText("- [ ] It works.\n- [ ] `make check` passes.");
    const problems = await check([story("First", [], wrong), story("Second")]);
    assert.deepEqual(problems, ['story 1: the last acceptance criteria must be, in order: "`make check` passes.", "The `ci` workflow passes for `widget`."']);
  });

  it("drops the Story template's headings from the Parent's required headings", async () => {
    const withStories = await check(TWO);
    assert.deepEqual(withStories, []);
    // Without Stories the same Spec lacks "Acceptance criteria", which the full template requires.
    const without = await specProblems(PARENT, FULL, config, base());
    assert.deepEqual(without, ['missing the "## Acceptance criteria" section']);
  });
});
