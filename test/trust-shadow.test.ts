import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { FACTORY_LOGIN, readShadow, recordShadow, type ShadowPayload } from "../shared/trust-shadow.ts";
import { FakeHost } from "./fake-host.ts";

const payload = (overrides: Partial<ShadowPayload> = {}): ShadowPayload => ({
  slice: { decision: "merge-approval", door: "two-way", tier: "open" },
  headSha: "sha-1",
  verdict: "approve",
  at: "2026-01-01T00:00:00.000Z",
  reviewUrl: "https://example.invalid/r/1",
  ...overrides,
});

function closedPr(host: FakeHost): number {
  return host.addPr({ title: "feat: x", body: "", branch: "x" });
}

async function verdictsOf(host: FakeHost, pr: number) {
  const read = await readShadow(host, pr);
  assert.equal(read.status, "read");
  return read.status === "read" ? read : assert.fail("the read failed");
}

describe("reading the shadow verdicts back from a closed, merged pull request", () => {
  it("returns a valid marker with its edit state and the review, close, and merge times", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    await recordShadow(host, pr, [payload()]);
    await host.prs.postReview(pr, { commitId: "sha-1", body: "x", comments: [] });
    host.close(pr, true);
    const read = await verdictsOf(host, pr);
    assert.equal(read.verdicts.length, 1);
    assert.equal(read.verdicts[0]?.payload.verdict, "approve");
    assert.equal(read.markers[0]?.edited, false);
    assert.equal(read.times.reviewedAt.length, 1);
    assert.equal(typeof read.times.closedAt, "string");
    assert.equal(read.times.mergedAt, read.times.closedAt);
  });

  it("counts an edited marker as no verdict and reports its edit state", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    await recordShadow(host, pr, [payload()]);
    const comment = host.pr(pr).commentRecords[0];
    host.editComment(pr, comment?.id ?? "", comment?.body ?? "");
    host.close(pr, true);
    const read = await verdictsOf(host, pr);
    assert.deepEqual(read.verdicts, []);
    assert.equal(read.markers[0]?.edited, true);
  });

  it("counts a marker that another identity wrote as no verdict", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    await recordShadow(host, pr, [payload()]);
    const body = host.pr(pr).comments[0] ?? "";
    host.addComment(pr, "someone-else", body.replace("approve", "withhold"));
    const read = await verdictsOf(host, pr);
    assert.deepEqual(
      read.verdicts.map((entry) => entry.payload.verdict),
      ["approve"],
    );
    assert.equal(read.markers.length, 2);
  });

  it("collapses each marker it posts, and the marker stays readable", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    await recordShadow(host, pr, [payload(), payload({ headSha: "sha-2" })]);
    const ids = host.pr(pr).commentRecords.map((record) => record.id);
    assert.equal(ids.length, 2);
    assert.deepEqual([...host.collapsedComments].sort(), [...ids].sort());
    assert.equal((await verdictsOf(host, pr)).markers.length, 2);
  });

  it("still records an entry when another identity or an edit forged its marker", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    host.addComment(pr, "someone-else", `<!-- factory-shadow:v1 ${JSON.stringify(payload())} -->`);
    await recordShadow(host, pr, [payload()]);
    const read = await verdictsOf(host, pr);
    assert.equal(read.verdicts.length, 1);
    await recordShadow(host, pr, [payload({ headSha: "sha-2" })]);
    const comment = host.pr(pr).commentRecords.find((record) => record.author === FACTORY_LOGIN && record.body.includes("sha-2"));
    host.editComment(pr, comment?.id ?? "", comment?.body ?? "");
    await recordShadow(host, pr, [payload({ headSha: "sha-2" })]);
    assert.equal((await verdictsOf(host, pr)).verdicts.length, 1);
  });

  it("counts a marker with a malformed payload as no verdict", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    host.addComment(pr, FACTORY_LOGIN, "<!-- factory-shadow:v1 {\"verdict\":\"maybe\"} -->");
    host.addComment(pr, FACTORY_LOGIN, "<!-- factory-shadow:v1 not json -->");
    const read = await verdictsOf(host, pr);
    assert.deepEqual(read.verdicts, []);
  });

  it("treats the entries for an earlier head SHA as superseded", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    await recordShadow(host, pr, [payload({ headSha: "sha-1", verdict: "withhold" })]);
    await recordShadow(host, pr, [payload({ headSha: "sha-2", verdict: "approve" })]);
    const read = await verdictsOf(host, pr);
    assert.deepEqual(
      read.verdicts.map((entry) => [entry.payload.headSha, entry.payload.verdict]),
      [["sha-2", "approve"]],
    );
    assert.deepEqual(
      read.superseded.map((entry) => entry.payload.headSha),
      ["sha-1"],
    );
  });

  it("writes no second entry for the same head SHA and key", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    await recordShadow(host, pr, [payload()]);
    await recordShadow(host, pr, [payload()]);
    assert.equal(host.pr(pr).comments.length, 1);
  });
});

describe("a failed read", () => {
  it("reports the read as failed and not as no markers", async () => {
    const host = new FakeHost();
    const pr = closedPr(host);
    host.failPrReads = true;
    const read = await readShadow(host, pr);
    assert.equal(read.status, "failed");
    assert.match(read.status === "failed" ? read.reason : "", /comment read failed/);
  });
});
