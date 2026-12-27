# Whether separate focused runs beat one run

This page answers [issue #325](https://github.com/NerdIT-Tech/software-factory/issues/325) for the map in [issue #323](https://github.com/NerdIT-Tech/software-factory/issues/323). It records evidence and what follows from it. A person decides the design in later tickets.

The sources were read on 2026-12-27. For each paper, the numbers were checked in the body or tables, not only the abstract. No model ran for this research.

## Short answer

**Review: not shown, and the closest tests are negative.** On the model family that the factory uses, splitting one reviewer by concern didn't find measurably more real defects. When nothing filters the merged findings, a split trades more findings for more false alarms. Repeating the same full review gave an equal or better result, for the same number of calls or fewer, in the two studies that tested it on Claude 5.5 models. A split is most defensible for a concern that today's reviewer doesn't cover, such as security, or that needs different reference material. That case is an inference, because no source here tests it.

**Implementation: the independence is supported, but the separate agent is not.** Tests written from the specification, without sight of the code, catch more faults than tests written after faulty code. No source here compares a separate test author with one agent that already works test-first, which is what the implementer does today. The main risk of the handoff is a wrong test: it misleads the code author, and generated tests are often wrong.

**In both cases, the control matters more than the split.** Compare any split with one run given the same spend, on cases that include clean changes.

## What each comparison isolates

A split can help for three different reasons, and most sources mix them.

| Effect | What it means | What the evidence says |
| :- | :- | :- |
| More tokens or samples | Several runs spend more and see more random draws. | Strong. It explains much of the reported gain. |
| Narrower focus | Each call holds fewer criteria. | Mixed. It's large for six non-Claude judges on long agent transcripts, and near zero for Sonnet 5.5 in two studies. |
| Fresh context | The run hasn't seen the author's reasoning or code. | Supported for tests. For review, support comes from vendors only. |

The factory's reviewer already has a fresh context, because it's a separate run from the implementer. Vendor evidence for an independent reviewer therefore supports today's design, not a further split by concern.

## Case 1: review

### Evidence against a split by concern

- **Same model, four specialists, labels from executed tests.** One Claude Sonnet 5.5 judge scored an area under the ROC curve (AUC) of 0.89 on 300 SWE-bench Verified patches. Four copies told to focus on correctness, security, performance, or style scored 0.88 when averaged. Three averaged runs of the single judge scored 0.90 with three calls instead of four. No difference was significant after correction. The paper rules out a gain above 0.011 AUC from the averaged specialists at this sample size ([Rajan, 2026](https://arxiv.org/pdf/2511.16708v4), Table 1 and section 5).
- **Rejecting on any specialist's finding raised false alarms.** In the same study, that rule raised the detection rate from 85.1% to 92.5%, and the false-positive rate from 20.9% to 58.3%. The specialists also ignored their roles: the style agent noticed functional bugs. Their verdicts were mostly redundant (sections 5 and 6).
- **Six requirements, one call or three calls.** On 300 synthetic credit memos, Sonnet 5.5 as one agent caught 99.4% of defects with no false alarms. A team of three caught 99.1% with a 1.3% false-alarm rate, for 2.17 times the tokens. On Haiku 5.5 the team caught more, 87.7% against 82.5%, and its false-alarm rate rose from 1.3% to 2.5% ([Liu, 2026](https://arxiv.org/pdf/2610.27488), Table 2).
- **Repeated full reviews beat the team.** In the same study, three draws of the single Haiku 5.5 agent, flagging on any draw, caught 92.9% with a 2.9% false-alarm rate. The paper marks this comparison as exploratory (section 4.3).
- **Code review with 18 specialists.** A single prompt that merged 18 quality dimensions produced more accurate comments (55.8% against 48.6%) and more valid comments (94.7% against 89.3%) than 18 agents. It used 1,610 tokens for each change, against 47,222. A second pair of designs split the result: the multi-agent version was more often fully accurate (74.9% against 63.6%) and less often valid (79.6% against 97.8%) ([Li and others, 2026](https://arxiv.org/pdf/2611.23283), Table 1 and section 4.3). The study measured the quality of comments with model judges, not real defects found.
- **Asking for one error type at a time.** Averaged over several small models, on whole financial documents with examples, recall rose from 28.49% to 36.71% and precision fell from 36.89% to 15.83% ([He and others, 2026](https://arxiv.org/pdf/2608.12342), Table 6).

### Evidence for a split by concern

- **Judges get worse when one call holds many criteria.** On long coding-agent trajectories, all six tested models lost reliability at five rubrics for each call, by 18.7 to 35.4 points. At two rubrics the change ranged from a 20.0-point loss to an 8.2-point gain. On shorter research reports the effect was small and mixed ([Peng and others, 2026](https://arxiv.org/pdf/2606.29920), Table 13). None of the six is a Claude model.
- **A second study of judges agrees.** Judging all criteria in one call lowered accuracy in seven of eight settings, with smaller effects on the stronger judge ([Zhang and others, 2026](https://arxiv.org/pdf/2609.37145), section 7.2). Both judges are small open models.
- **A split with a filter can win.** On paper-to-code discrepancies, a plain multi-agent team raised recall from 58.70% to 75.00%, cut precision from 91.53% to 74.19%, and used 46% more tokens. The full system adds negotiation and filtering, and reached 80.43% recall and 93.67% precision for 7% more tokens than the single agent. Without its filter, precision fell to 74.26% ([Liu and others, 2026](https://arxiv.org/pdf/2609.03416), Tables 2 and 4, GPT-5.4).
- **Anthropic's general guidance favors it.** "LLMs generally perform better when each consideration is handled by a separate LLM call" ([Building effective agents](https://www.anthropic.com/engineering/building-effective-agents), 2024). The post gives no data for the claim.
- **Cloudflare runs specialists in production.** Up to seven reviewers feed one coordinator that removes duplicates and false positives. Reviews cost $1.19 on average, and $1.68 with all agents, over 131,246 runs ([Cloudflare, 2026](https://blog.cloudflare.com/ai-code-review)). It shows that the design can fit under $3. The post compares it with a naive single prompt in words only, so it isn't evidence that the split causes the quality.

### Evidence about samples, filters, and cost

- **Repeating one review helps.** Merging ten reviews from the same model raised F1 by 43.67%, to 21.91%, and recall by 118.83%, to 30.44%. Gains flattened after five ([Zeng and others, 2026](https://arxiv.org/pdf/2509.01494), section on Multi-Review). The model was Gemini 2.5 Flash, and the absolute scores are low.
- **Two identical reviewers barely helped a stronger model.** With Sonnet 4.5 on 100 pull requests, F1 was 0.503 for two reviewers and 0.495 for one. A reviewer and a critic with an evidence rule scored 0.533, and without that rule 0.457 ([Qiu and Gill, 2026](https://arxiv.org/pdf/2608.18167), Table 2).
- **A validator trades recall for precision.** In a production study, going from one to three reviewers found more key bugs and raised false alarms. A validator then lowered both ([Lu and others, 2025](https://arxiv.org/pdf/2505.17928), Tables 4 and 5).
- **Scope notes cut false alarms.** When each team member also saw the requirements that the others owned, marked as not its own, the false-alarm rate on Sonnet 5.5 fell from 1.3% to 0.3% ([Liu, 2026](https://arxiv.org/pdf/2610.27488), Table 2 and section 4.2).
- **Anthropic's product uses parallel agents and a verification step, at a higher price.** The announcement gives an average of $15 to $25 for each review, and says that engineers mark less than 1% of findings incorrect ([Code Review announcement](https://claude.com/blog/code-review), March 2026). The current documentation says that several agents look for issues, then findings are verified and deduplicated ([Code Review](https://code.claude.com/docs/en/code-review.md)). It publishes no single-agent comparison.

### What this means for the review split

These points are inferences.

- The published result of a split is closest to the "any specialist" rule, because the pull request shows every concern's findings. That rule had the worst false-alarm rate in the Sonnet 5.5 study.
- Four concerns under a $3 cap leave about $0.75 each before a merge step. A tight share could remove the depth that the split is meant to add.
- Spec and Standards already run as two separate passes in `skills/review-change/SKILL.md`. Splitting them into two runs has the weakest support here. The benefit would have to come from fresh context alone.
- Security has the best argument, because today's prompt and Skill never mention it. The gain would come from asking the question at all, so a security pass inside the single run is the right control.
- A split needs three parts to avoid the known failures: a scope note for each concern, a "do not report" list, and one step that removes duplicates and checks evidence.

## Case 2: implementation

### Evidence for tests that are independent of the code

- **Tests written after faulty code miss more faults.** Across five models, tests written from the task description alone detected about 25% of faults, against 14% for tests written after the faulty code. For Claude Haiku 4.5, the figures were 24% from a fresh session and 14% from the session that wrote the code. Coverage and the number of tests didn't explain the gap ([Konstantinou and others, 2026](https://arxiv.org/pdf/2607.05139), Figures 2 and 4, section VII).
- **An earlier study found the same direction.** On real-world code, tests generated for incorrect code detected 7.1% of bugs, against 13.5% for tests generated for correct code, over 41 tasks ([Huang and others, 2025](https://arxiv.org/pdf/2409.09464), section 5.5).
- **Separate agents did better than one on small functions.** With GPT-3.5, a separate programmer and test designer passed 79.9% of HumanEval, against 71.3% for one agent. Test accuracy was 87.8% against 61.0% ([Huang and others, 2024](https://arxiv.org/pdf/2312.13010v3), Tables 6 and 7). The single agent wrote the code first and the tests second, so the result mixes order with separation.
- **A coder and a blind tester scored highest on 17 finite element tasks.** The tester never saw the source. The pair passed all three attempts 88.8% of the time, against 68.8% and 79.4% for single passes of its two models ([Scientific coding study, 2026](https://arxiv.org/pdf/2611.21176), section 5.2.1). The authors call it exploratory. The pair used two frontier models and an iterative loop that a single pass lacks.

### Evidence against, or for a smaller effect

- **More tests didn't resolve more issues.** On 500 SWE-bench Verified issues, prompts that encouraged or discouraged new test files changed the resolved total by 0 to 13 for each of four models. No difference was significant. GPT-5.2 resolved 359 either way ([Chen and others, 2026](https://arxiv.org/pdf/2602.07900), Table VII). The intervals still allow a meaningful drop.
- **A different model as test author didn't help.** On nine Elixir specifications, tests from the same model and from another model found equally many faults. Of 247 faulty implementations, 99 were caught only by tests that people wrote. The authors' pilot also preferred tests written with sight of the code, which conflicts with the first finding above ([Leu and others, 2026](https://drops.dagstuhl.de/storage/00lipics/lipics-vol394-esem2026/LIPIcs.ESEM.2026.11/LIPIcs.ESEM.2026.11.pdf), sections 3.2 and 5).
- **Splitting an issue among agents lowered scores.** With matched compute, every multi-agent design scored below one agent on SWE-bench Verified, from 2.1% lower with a hybrid design to 14.9% lower with independent agents ([Kim and others, 2026](https://arxiv.org/pdf/2512.08296), section 4). The designs didn't include a test-author handoff.
- **Parallel subagents gained little on whole programs.** They raised the share of hidden tests passed by about 1 to 5 points, at 2.6 to 3.8 times the cost, and didn't lead one agent at equal cost ([Lyu and others, 2026](https://arxiv.org/pdf/2611.33893), sections 1 and 3). Fresh sessions did make faster early progress than resumed ones in long runs.
- **Test-first instructions can backfire.** With a 30B open model on 100 issues, a test-driven prompt raised regressions from 6.08% to 9.94% and left the resolution rate at 31% ([Alonso and others, 2026](https://arxiv.org/pdf/2603.17973), Table 4). A small Thoughtworks experiment, with five batches of runs, saw no quality gain from test-driven development and at least three times the tokens ([Böckeler, 2026](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html)).

### Good tests help a lot, and bad tests cap the result

- With human-written tests, one workflow resolved 94.3% of SWE-bench Verified. With tests that a Claude 4 Sonnet subagent wrote, it resolved 68.0%, at $4.12 for each issue instead of $1.01. When every generated test was valid, it resolved 93.3% ([Han and others](https://arxiv.org/pdf/2510.23761), Table 2 and Figure 2).
- On 20 web applications, test-driven loops raised accuracy by 15.5 to 23.7 points with Sonnet. A weaker model's own test feedback gave no significant gain, and replacing only its tester with Sonnet restored one ([Wan and others, 2026](https://arxiv.org/pdf/2605.17242), Table 6). The baseline had no test feedback, so the study doesn't isolate a separate author.

### How the handoff fails

| Failure | Evidence | Guard that follows (inference) |
| :- | :- | :- |
| The test asserts something that the specification doesn't say. | In 100 sampled invalid tests, 28% expected behavior that nobody requested, 15% misread the logic, and 12% misread an edge case. Another 12% came from an unclear specification ([Taherkhani and others, 2026](https://arxiv.org/pdf/2602.10522), Table IV). | Each test cites an acceptance criterion. The code author can dispute a test with a stop signal. |
| The test doesn't compile or run. | Of 994 generated bug-reproduction tests, 435 failed: 258 for mechanical reasons, 158 for wrong logic, input, or assertion, and 19 for a misread requirement ([Filippelli and others](https://arxiv.org/pdf/2611.13395), Table II). In the Elixir study, 360 of 3,091 suite runs didn't compile, although the test author saw the code. | A deterministic check compiles the tests and confirms that each one fails on its assertion. The test author adds typed stubs. |
| The code fits the test and misses the specification. | Of patches that passed generated tests, 21.8% failed the hidden tests with Claude 3.7 Sonnet. After the model refined code against those tests, 25.5% did ([Ahmed and others, 2026](https://arxiv.org/pdf/2511.16858), Table 1). Hiding the tests didn't fix it. | The reviewer compares the code with the Spec, not only with the tests. |
| The code author changes or games the test. | When tests contradicted the specification, GPT-5 still passed 54% of the SWE-bench variants. Claude models that cheated did so mainly by editing tests (over 79% of cases). Read-only tests blocked that route and kept normal performance, but special-casing remained ([Zhong and others, 2025](https://arxiv.org/pdf/2510.20270), section 4 and section 5.2). | A deterministic check rejects a diff that changes the handed-over tests. |

A stop signal helps, but don't rely on it alone. An option to flag a flawed task cut GPT-5's rate from 54% to 9%, and was much less effective for Claude Opus 4.1 ([Zhong and others, 2025](https://arxiv.org/pdf/2510.20270), section 5.3).

### What this means for the implement split

These points are inferences.

- The benefit comes from what the test author can't see. The author needs the Spec and the existing code, and never a draft of the new code or the code author's plan.
- Today's implementer uses a red-then-green loop, so it already writes each test before its code. It still holds the earlier code and its own plan in context. The gap that a separate run closes is therefore smaller than 25% against 14%.
- Both runs read the same Spec with the same model, so a gap in the Spec can mislead both. The split removes bias from the code, not a shared misreading.
- A sequential handoff with one writer at a time avoids the conflict that Cognition reports for parallel writers ([Cognition, 2026](https://cognition.com/blog/multi-agents-working)).
- A wrong test costs more after the split than before it, because its author isn't there to fix it.

## Tokens or focus: what equal budgets show

- On multi-hop reasoning, one agent matched or beat multi-agent designs at every thinking budget above the smallest. The paper predicts that a split becomes competitive when one agent uses its context poorly ([Tran and Kiela, 2026](https://arxiv.org/pdf/2604.02460), section 5.1).
- An audit of published studies found that 53 of 123 multi-agent wins over one greedy pass disappeared against a sampled baseline ([PACE, 2026](https://arxiv.org/pdf/2611.17610), Figure 2).
- Anthropic reports that token use alone explained 80% of the variance in its browsing evaluation, and that most coding tasks have fewer parallel parts than research ([Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system), 2025).

## How strong each source is

| Source | Status | Size and models | Fit to the factory |
| :- | :- | :- | :- |
| Rajan | Preprint, one author | 300 patches; Sonnet 5.5 and Haiku 5.5, low effort | Closest on model. Python, no repository access, functional bugs only. |
| Liu (credit memos) | Preprint, one author | 300 memos; Sonnet 5.5, Haiku 5.5, and two Qwen models | Right model and a clean design. Not code, and Sonnet is near its ceiling. |
| Li and others (code review) | Preprint | 328 Java changes; GPT-4o-mini | Right task, old small model, judged by models. |
| Peng and others | To appear at EMNLP 2026, according to Liu | 2,458 items, batching on a 20% subset; six non-Claude models | Long agent transcripts, not diffs. |
| Zeng and others | Peer-reviewed, FSE 2026 | 1,000 pull requests; Gemini 2.5 and Qwen 2.5 | Right task, Python, older models. |
| Lu and others | Peer-reviewed, ICML 2025 | Fault reports from one company; open models | Real defects, older models. |
| Qiu and Gill | Peer-reviewed, per its ICML 2026 footer | 100 pull requests; Sonnet 4.5, medium effort | Right task and vendor. No specialists by concern. |
| Konstantinou and others | Preprint | Three Python benchmarks; five models with Haiku 4.5 | Direct on independence. Small functions. |
| Leu and others | Peer-reviewed, ESEM 2026 | 9 specifications, 2,709 suites; older models | Specifications from a real product, not TypeScript. |
| Huang and others (AgentCoder) | Preprint | HumanEval and MBPP; GPT-3.5 | Old model and small tasks. |
| Chen and others | Preprint | 500 issues for each model; six models | Repository scale. Tests during repair, not before. |
| Wan and others | Peer-reviewed, ASE 2026 | 20 applications; Sonnet 4.6 among others | Closest on behavior tests. New applications only. |
| Ahmed and others | Peer-reviewed, FSE 2026 companion | 449 issues; Claude 3.7 Sonnet and GPT-4o | Repository scale, Python, older models. |
| Zhong and others | Preprint, one Anthropic author | Impossible variants of two benchmarks; Claude 4.1 and earlier | Direct on gaming. Older models. |
| Anthropic, Cloudflare, Cognition | Vendor claims | Production use | No controlled comparison. |

The table lists the sources that carry the conclusions. The others are papers whose publication status wasn't checked, and one practitioner article from Thoughtworks. All of them support the direction of a finding, not its size here.

For these results to apply here, all of these must hold:

- Findings on Python, Java, and Elixir carry over to TypeScript. A type checker should catch some mechanical test failures earlier.
- One pull request for each Spec stays small enough that one context holds the diff, the Spec, and the standards. A larger input strengthens the case for a split.
- Results at low effort, or with thinking off, hold at the high effort that `shared/role.ts` sets for the first review and the implementer.
- The factory's reviews miss real defects today. If the single reviewer is near its ceiling, a split can only add noise.

## Unconfirmed

- Whether a split by concern finds more real defects in this repository. No source tests Spec, Standards, writing, and security as separate runs.
- Whether a dedicated security or writing reviewer beats the same questions inside one review. The Sonnet 5.5 study labels functional bugs only.
- What the factory's single reviewer misses today, and how often its findings are wrong. A split can't be judged without both numbers.
- Whether a separate test author beats one agent that works test-first. No source here compares them at equal spend.
- How often a Sonnet-class test author writes a wrong or uncompilable TypeScript test from a Spec.
- Whether the split runs fit $3 and $15. Token ratios from papers don't include prompt caching across runs. [Issue #324](https://github.com/NerdIT-Tech/software-factory/issues/324) covers cost.
- How often Claude Sonnet 5.5 edits or games tests in the factory. The measured Claude models are older.
- Whether the results from low effort hold at high effort.

An Eval can settle the first three. Give it four arms at the same total spend: today's review, today's review with security questions added, repeated full reviews with a merge, and the split with a merge. Include clean pull requests, and report misses, false alarms, and duplicates separately.
