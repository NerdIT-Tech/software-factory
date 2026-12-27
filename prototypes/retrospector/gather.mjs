// PROTOTYPE, throwaway. Gathers one closed issue's evidence as the `agent` job would.
// Usage: node gather.mjs <issue> <out dir> [existing-improvements.json]
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
const [issueNo, out, existingFile] = process.argv.slice(2);
const repo = "NerdIT-Tech/software-factory";
const sh = (c, a) => execFileSync(c, a, { encoding: "utf8", maxBuffer: 1 << 28 });
const api = (p) => JSON.parse(sh("gh", ["api", "--paginate", "--slurp", `repos/${repo}/${p}`])).flat();
const one = (p) => JSON.parse(sh("gh", ["api", `repos/${repo}/${p}`]));
const BOTS = new Set(["github-actions[bot]", "michaeldcanady-sandcastle-bot[bot]"]);
rmSync(out, { recursive: true, force: true });
const index = {};
const put = (id, text, what, url) => { const f = join(out, "evidence", id); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text); index[id] = { what, url }; };
const role = (login) => (BOTS.has(login) ? "factory" : "person");
const min = (t) => t.slice(0, 16).replace("T", " ");

const issue = one(`issues/${issueNo}`);
const closed = issue.closed_at;
const before = (t) => t <= new Date(Date.parse(closed) + 60000).toISOString();
const gaps = [];
const edits = JSON.parse(sh("gh", ["api", "graphql", "-f", `query={repository(owner:"NerdIT-Tech",name:"software-factory"){issue(number:${issueNo}){userContentEdits(first:50){nodes{createdAt editor{login} diff}}}}}`])).data.repository.issue.userContentEdits.nodes.reverse();
const bodies = edits.length ? edits.map((e) => ({ at: e.createdAt, by: e.editor?.login, text: e.diff })) : [{ at: issue.created_at, by: issue.user.login, text: issue.body }];
bodies.forEach((b, i) => put(`issue/body-${i + 1}.md`, b.text, `issue body, version ${i + 1} of ${bodies.length}, ${min(b.at)}, by ${b.by}${i === bodies.length - 1 ? " (the body at close)" : ""}`, issue.html_url));
const rows = [];
for (const c of api(`issues/${issueNo}/comments`).filter((c) => before(c.created_at))) {
  if (c.user.type === "Bot" && !BOTS.has(c.user.login)) continue;
  put(`issue/comment-${c.id}.md`, c.body, `comment, ${min(c.created_at)}, ${role(c.user.login)} (${c.user.login})`, c.html_url);
}
const tl = api(`issues/${issueNo}/timeline`);
const prs = new Set();
for (const e of tl) {
  if (e.event === "cross-referenced") { const s = e.source.issue; if (s.pull_request && s.user.login.includes("sandcastle") && s.body?.startsWith(`Closes #${issueNo}.`)) prs.add(s.number); }
  if (["labeled", "unlabeled"].includes(e.event) && e.label.name.startsWith("agent:")) rows.push([e.created_at, `${e.event === "labeled" ? "+" : "-"} \`${e.label.name}\``, `${role(e.actor.login)} (${e.actor.login})`]);
  if (["closed", "reopened"].includes(e.event)) rows.push([e.created_at, `issue ${e.event}`, `${role(e.actor.login)} (${e.actor.login})`]);
}
let comparison;
for (const n of [...prs]) {
  const pr = one(`pulls/${n}`);
  put(`pr-${n}/pull-request.md`, `# ${pr.title}\n\n${pr.body}`, `pull request #${n}: title and body at close`, pr.html_url);
  put(`pr-${n}/diffstat.md`, api(`pulls/${n}/files`).map((f) => `${f.filename} +${f.additions} -${f.deletions}`).join("\n"), `pull request #${n}: diffstat`, `${pr.html_url}/files`);
  const commits = api(`pulls/${n}/commits`);
  put(`pr-${n}/commits.md`, commits.map((c) => `## ${c.sha.slice(0, 7)}, ${min(c.commit.author.date)}, ${c.commit.author.name === "software-factory" ? "factory" : `person (${c.author?.login ?? c.commit.author.name})`}\n\n${c.commit.message}`).join("\n\n"), `pull request #${n}: ${commits.length} commits`, `${pr.html_url}/commits`);
  for (const c of commits) rows.push([c.commit.author.date, `PR #${n}: commit ${c.sha.slice(0, 7)}`, c.commit.author.name === "software-factory" ? "factory" : `person (${c.author?.login})`]);
  const inline = api(`pulls/${n}/comments`);
  for (const r of api(`pulls/${n}/reviews`)) {
    const mine = inline.filter((c) => c.pull_request_review_id === r.id);
    put(`pr-${n}/review-${r.id}.md`, [r.body, ...mine.map((c) => `### Inline, ${c.path}:${c.line ?? c.original_line}\n\n${c.body}`)].join("\n\n"), `pull request #${n}: review of ${r.commit_id.slice(0, 7)}, ${min(r.submitted_at)}, ${role(r.user.login)} (${r.user.login})`, r.html_url);
    rows.push([r.submitted_at, `PR #${n}: review of ${r.commit_id.slice(0, 7)}`, `${role(r.user.login)} (${r.user.login})`]);
  }
  for (const c of api(`issues/${n}/comments`)) {
    if (c.body.startsWith("<!-- factory-shadow")) continue;
    if (c.body.startsWith("<!-- factory-compare")) { const p = JSON.parse(c.body.replace(/^<!-- factory-compare:v1 /, "").replace(/ -->\s*$/, "")); if (p.slice.decision === "merge-approval") comparison = { outcome: p.outcome, url: c.html_url }; continue; }
    if (c.user.type === "Bot" && !BOTS.has(c.user.login)) continue;
    put(`pr-${n}/comment-${c.id}.md`, c.body, `pull request #${n}: comment, ${min(c.created_at)}, ${role(c.user.login)} (${c.user.login})`, c.html_url);
  }
  for (const e of api(`issues/${n}/timeline`)) {
    if (e.event === "renamed") rows.push([e.created_at, `PR #${n}: renamed from "${e.rename.from}" to "${e.rename.to}"`, `${role(e.actor.login)} (${e.actor.login})`]);
    if (e.event === "merged" || (e.event === "labeled" && e.label.name.startsWith("agent:"))) rows.push([e.created_at, `PR #${n}: ${e.event} ${e.label?.name ?? ""}`, `${role(e.actor.login)} (${e.actor.login})`]);
  }
}
rows.sort((a, b) => (a[0] < b[0] ? -1 : 1));
// The base as installed when the issue closed.
sh("git", ["fetch", "-q", "origin", "main"]);
const sha = sh("git", ["rev-list", "-1", `--before=${closed}`, "origin/main"]).trim();
const files = sh("git", ["ls-tree", "-r", "--full-tree", "--name-only", sha]).trim().split("\n").filter((f) => /^(prompts\/|CHANGELOG\.md$|\.factory\/config\.ts$|skills\/|(shared|spec|implement|pr-review|address-review|closeout|setup)\/.*\.ts$|[a-z]+\.ts$)/.test(f) && !f.endsWith('.test.ts'));
for (const f of files) { const p = join(out, "evidence", f.startsWith(".factory") ? "config" : "base", f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, sh("git", ["show", `${sha}:${f}`])); }
const version = JSON.parse(sh("git", ["show", `${sha}:package.json`])).version;
gaps.push("No Run record exists for any run on this issue (they predate Run records), so turns, tokens, durations, and the base version of each stage are unknown.");
if (!comparison) gaps.push("No merge comparison exists for the factory pull requests.");
const merge = !comparison ? ["not graded", "no comparison was recorded"] : comparison.outcome === "no-verdict" ? ["not graded", "the comparison is `no-verdict`: no person's decision came before the shadow verdict showed"] : [{ match: "good", "cautious-miss": "mixed", "unsafe-miss": "poor" }[comparison.outcome], `the comparison is \`${comparison.outcome}\``];
const existing = existingFile ? JSON.parse(readFileSync(existingFile, "utf8")) : [];
existing.forEach((e, i) => { put(`improvements/${i + 1}.md`, `# ${e.title}\n\n${e.body}`, `existing Improvement (${e.target}, ${e.state}): ${e.title}`, e.url); });
const others = api("issues?state=all&per_page=100").filter((i) => !i.pull_request && i.number !== Number(issueNo) && i.created_at < closed && (i.closed_at === null || i.closed_at > closed)).sort((a, b) => (a.updated_at < b.updated_at ? 1 : -1)).slice(0, 100);
others.forEach((i) => existing.push({ url: i.html_url, title: i.title, listOnly: true }));
const meta = { issue: Number(issueNo), title: issue.title, url: issue.html_url, version, index, codeGrades: { mergeRecommendation: { value: merge[0], reason: merge[1], url: comparison?.url }, runCost: { value: "not graded", reason: "no Run records exist" } }, existing };
writeFileSync(join(out, "meta.json"), JSON.stringify(meta, null, 2));
const digest = `# Digest for issue #${issueNo}: ${issue.title}

- Closed: ${min(closed)} as ${issue.state_reason}
- Kind: an issue without Stories. Leave no grade out.
- Factory pull requests: ${[...prs].map((n) => `#${n}`).join(", ") || "none"}
- Factory base version at close: ${version}
- This issue is in the Factory base's own repository, so the content rule doesn't apply.
- Earlier Retrospectives on this issue: none

## Grades that code sets

- Merge recommendation: \`${merge[0]}\`, because ${merge[1]}.
- Run cost: \`not graded\`, because no Run records exist.

## Gaps

${gaps.map((g) => `- ${g}`).join("\n")}

## Timeline (UTC)

| Time | Event | By |
| :- | :- | :- |
${rows.map((r) => `| ${min(r[0])} | ${r[1]} | ${r[2]} |`).join("\n")}

## Run records

None. See "Gaps".

## Existing Improvements

${existing.some((e) => !e.listOnly) ? existing.filter((e) => !e.listOnly).map((e, i) => `- ${e.url} (${e.target}, ${e.state}): ${e.title}. Text: \`improvements/${i + 1}.md\``).join("\n") : "None."}

## Other open issues

People or the specifier filed these. Only the titles are here.

${existing.filter((e) => e.listOnly).map((e) => `- ${e.url}: ${e.title}`).join("\n")}

## Evidence files

${Object.entries(index).map(([id, v]) => `- \`${id}\`: ${v.what}`).join("\n")}

The base's own files are under \`base/\`, and the Repository config is under \`config/\`:

${files.map((f) => `- \`${f.startsWith(".factory") ? "config" : "base"}/${f}\``).join("\n")}
`;
writeFileSync(join(out, "evidence", "digest.md"), digest);
console.log(out, "files", Object.keys(index).length, "version", version, "prs", [...prs]);
