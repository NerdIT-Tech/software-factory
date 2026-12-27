// PROTOTYPE, throwaway. Checks one Output and renders what the `file` job would post.
// Usage: node render.mjs <gathered dir>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
const run = JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
const o = JSON.parse(/<retrospective>\s*([\s\S]*?)\s*<\/retrospective>/.exec(run.result)[1]);
const problems = [];
const ev = (list) => (list ?? []).map((id) => {
  const known = meta.index[id];
  if (known) return `[${id.replace(/^issue\//, "").replace(/\.md$/, "")}](${known.url})`;
  if (/^(base|config)\//.test(id)) return `\`${id}\``;
  problems.push(`unknown evidence file: ${id}`); return id;
}).join(", ");
for (const [k, g] of Object.entries(o.grades)) {
  if (g.value !== "not graded" && !g.evidence?.length) problems.push(`${k}: no evidence`);
  if (g.value === "poor") { const [, list, n] = /^(improvement|seenAgain|oneOff) (\d+)$/.exec(g.explainedBy ?? "") ?? []; const key = { improvement: "improvements", seenAgain: "seenAgain", oneOff: "oneOffs" }[list]; if (!o[key]?.[n - 1]) problems.push(`${k}: poor, and nothing explains it`); }
}
for (const s of o.seenAgain) if (!meta.existing.some((e) => e.url === s.url)) problems.push(`seenAgain isn't in the list: ${s.url}`);
const label = { scoping: "Scoping", implementation: "Implementation", review: "Review" };
const c = meta.codeGrades;
const rows = [
  ...Object.entries(o.grades).map(([k, g]) => `| ${label[k]} | **${g.value}** | ${g.reason} | ${ev(g.evidence)} |`),
  `| Merge recommendation | **${c.mergeRecommendation.value}** | Code: ${c.mergeRecommendation.reason}. | ${c.mergeRecommendation.url ? `[comparison](${c.mergeRecommendation.url})` : ""} |`,
  `| Run cost | **${c.runCost.value}** | Code: ${c.runCost.reason}. | |`,
];
const section = (title, items) => (items.length ? `\n## ${title}\n\n${items.join("\n")}\n` : "");
const counted = { rubric: 1, grades: { ...Object.fromEntries(Object.entries(o.grades).map(([k, g]) => [k, g.value])), mergeRecommendation: c.mergeRecommendation.value, runCost: c.runCost.value } };
const record = `<!-- factory-retrospective -->
<!-- factory-grades:v1 ${JSON.stringify(counted)} -->
<!-- factory-run {"role":"retrospector","turns":${run.num_turns},"maxTurns":40,"stop":"${run.subtype}","durationMs":${run.duration_ms}} -->

${o.summary}

| Grade | Value | Why | Evidence |
| :- | :- | :- | :- |
${rows.join("\n")}

Grades are as known when the issue closed. A \`good\` Review grade means no known miss.
${section("Keeps", o.keeps.map((k) => `- **${k.practice}** ${k.why} (${ev(k.evidence)})`))}${section("Improvements", o.improvements.slice(0, 3).map((i, n) => `${n + 1}. #NEW${n + 1} ${i.title} (${i.target})`))}${section("Seen again", o.seenAgain.map((s) => `- ${s.url}: ${s.adds}`))}${section("One-offs", o.oneOffs.map((x) => `- ${x.text} (${ev(x.evidence)})`))}${section("Fixed since", o.fixedSince.map((x) => `- ${x.text} Fixed in ${x.version}. (${ev(x.evidence)})`))}${o.improvements.length > 3 ? `\nNot filed, over the cap of 3: ${o.improvements.slice(3).map((i) => i.title).join("; ")}\n` : ""}`;
writeFileSync(join(dir, "keep-record.md"), record);
o.improvements.slice(0, 3).forEach((i, n) => writeFileSync(join(dir, `improvement-${n + 1}.md`), `# ${i.title}

<!-- factory-improvement source=0 -->

## What happened

${i.problem}

## Cause

${i.cause}

## What to change

${i.change}

Files: ${i.paths.map((p) => `\`${p.replace(/^(base|config)\//, "")}\``).join(", ") || "none named"}

From the Retrospective on [${meta.title}](${meta.url}).
`));
console.log(dir.split("/").at(-1), problems.length ? problems : "valid");
