import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { FactoryHost } from "../shared/host.ts";
import { LABELS } from "../shared/labels.ts";
import type { Edit } from "../shared/lifecycle.ts";
import { FakeHost, person } from "../test/fake-host.ts";
import { applyHumanReview } from "./labels.ts";

interface RecordingHost {
  readonly host: FactoryHost;
  readonly fake: FakeHost;
  /** Each edit that reached `editLabels`, in order. */
  readonly edits: Edit[];
}

/** A fake host whose pull request label edits are recorded. */
function recordingHost(): RecordingHost {
  const fake = new FakeHost();
  const edits: Edit[] = [];
  const host: FactoryHost = Object.assign(Object.create(fake) as FactoryHost, {
    prs: {
      ...fake.prs,
      editLabels: async (number: number, edit: Edit) => {
        edits.push(edit);
        await fake.prs.editLabels(number, edit);
      },
    },
  });
  return { host, fake, edits };
}

function addPr(fake: FakeHost, labels: string[]): number {
  return fake.addPr({ title: "A change", body: "", branch: "agent/issue-1", labels });
}

describe("applyHumanReview", () => {
  it("adds the human-review label to a pull request that lacks it", async () => {
    const { host, fake, edits } = recordingHost();
    const number = addPr(fake, [LABELS.doorTwoWay]);
    await applyHumanReview(host, number);
    assert.deepEqual((await fake.prs.view(number)).labels, [LABELS.doorTwoWay, LABELS.humanReview]);
    assert.deepEqual(edits, [{ add: [LABELS.humanReview], remove: [] }]);
  });

  it("makes no edit when the pull request carries the label, and leaves the other labels as they were", async () => {
    const { host, fake, edits } = recordingHost();
    const number = addPr(fake, [LABELS.humanReview, LABELS.doorOneWay]);
    await applyHumanReview(host, number);
    assert.deepEqual(edits, []);
    assert.deepEqual((await fake.prs.view(number)).labels, [LABELS.humanReview, LABELS.doorOneWay]);
  });

  it("reads the live labels, so a label that a person added after the host was read isn't added twice", async () => {
    const { host, fake, edits } = recordingHost();
    const number = addPr(fake, []);
    await fake.prs.view(number);
    fake.addLabel(number, LABELS.humanReview, person("a-person"));
    await applyHumanReview(host, number);
    assert.deepEqual(edits, []);
    assert.deepEqual((await fake.prs.view(number)).labels, [LABELS.humanReview]);
  });
});
