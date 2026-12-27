import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FakeHost } from "../test/fake-host.ts";
import { LABELS } from "./labels.ts";
import { moveOnce } from "./move.ts";

const RUN = "https://example.invalid/run/1";
const record = `<!-- factory-move event=spec-failed from=NeedsSpec to=Respeccing run=${RUN} -->`;

describe("moveOnce", () => {
  const input = (number: number) => ({ number, event: "spec-failed" as const, runUrl: RUN, comment: () => "failed" });

  it("throws when the run has no comment and the event is illegal at the stage", async () => {
    const host = new FakeHost();
    const number = host.addIssue({ title: "t", body: "b", labels: [LABELS.candidate] });
    await assert.rejects(moveOnce(host, input(number)), /event "spec-failed" is illegal for issue #1 at stage Specced/);
  });

  it("takes a comment from the REST spelling of the factory's login as this run's comment", async () => {
    const host = new FakeHost();
    const number = host.addIssue({ title: "t", body: "b", labels: [LABELS.spec, LABELS.recovered] });
    host.addPersonComment(number, `failed\n\n${record}`, "github-actions[bot]");
    await moveOnce(host, input(number));
    assert.equal(host.issue(number).comments.length, 1);
    assert.deepEqual(host.dispatches, []);
  });
});
