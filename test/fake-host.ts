// An in-memory factory host for flow tests. It keeps issues, pull requests,
// branches, and dispatches, and runs scripted agents instead of a model.
//
// Branches are overlays on one base tree: each commit records a message and the
// files it writes (null deletes a file). A pull request's head sha names its
// branch and commit count, so a revision of that sha reads the branch's tree.

import type { ZodType } from "zod";
import type { RevisionReader } from "../shared/config.ts";
import type { AgentRequest, Blocker, CheckResult, CloseReason, FactoryHost, IssueLabelEvent, IssueState, LabelEvent, LinkedIssue, PrActor, PrComment, PrDecision, PrTimes, PrView, ReviewPost } from "../shared/host.ts";
import { AGENT_EMAIL } from "../shared/identity.ts";
import type { Issue } from "../shared/issue.ts";
import type { Edit } from "../shared/lifecycle.ts";
import type { RoleName } from "../shared/role.ts";
import { FACTORY_LOGIN } from "../shared/trust-shadow.ts";
import type { FakeHost as PublishedFakeHost } from "../testing.ts";

/** How `gh issue view` spells the factory's login in a comment's `author.login`. */
const FACTORY_AUTHOR = "github-actions";

export type Files = Readonly<Record<string, string | null>>;

interface Commit {
  readonly message: string;
  readonly files: Files;
  readonly author: string;
}

interface FakeIssue {
  number: number;
  title: string;
  body: string;
  labels: string[];
  issueType: string | undefined;
  createdAt: string;
  comments: string[];
  /** The login of each comment's author, parallel to `comments`. Undefined when the account is gone. */
  commentAuthors: (string | undefined)[];
  state: IssueState;
  closeReason: CloseReason | undefined;
  /** When someone last edited the body. A title rename leaves it alone, as on GitHub. */
  lastEditedAt: string | undefined;
  renamedAt: string[];
  labelEvents: IssueLabelEvent[];
}

export interface FakePr {
  number: number;
  title: string;
  body: string;
  author: string;
  branch: string;
  base: string;
  labels: string[];
  draft: boolean;
  headRepository: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  /** The body of each comment. `commentRecords` holds the rest. */
  comments: string[];
  commentRecords: PrComment[];
  reviews: ReviewPost[];
  /** The login of each review's author, parallel to `reviews`. */
  reviewAuthors: string[];
  /** The submission time of each review in `reviews`. */
  reviewTimes: string[];
  closedAt: string | undefined;
  mergedAt: string | undefined;
  checks: CheckResult[];
  /** The checks that branch protection requires on the head commit. */
  requiredChecks: CheckResult[];
  approvals: { actor: PrActor; at: string }[];
  closedBy: { actor: PrActor; at: string } | undefined;
  labelEvents: LabelEvent[];
}

/** A person's account, as the host reports it. */
export function person(login: string): PrActor {
  return { login, person: true };
}

/** The factory's own account, which is a bot. */
const FACTORY_ACTOR: PrActor = { login: FACTORY_LOGIN, person: false };

/** What a scripted agent run returns: text for a text or commit run, or an object for an object run. */
export type AgentReply = string | object;
export type AgentHandler = (request: AgentRequest, host: FakeHost) => AgentReply | Promise<AgentReply>;

const REPOSITORY = "owner/repo";
const APP_SLUG = "factory-app";

/**
 * The whole fake host, which only the base's own tests import. testing.ts
 * publishes part of it: an Adopter sees the members of `PublishedFakeHost`.
 */
export class FakeHost implements FactoryHost, PublishedFakeHost {
  readonly repository = REPOSITORY;
  readonly appSlug = APP_SLUG;
  readonly issueStore = new Map<number, FakeIssue>();
  readonly prStore = new Map<number, FakePr>();
  readonly branches = new Map<string, Commit[]>();
  readonly dispatches: { workflow: string; inputs: Readonly<Record<string, string>> }[] = [];
  readonly pushes: { localRef: string; branch: string }[] = [];
  readonly agentCalls: AgentRequest[] = [];
  /** Reviews GitHub rejects when they carry inline comments, as it does when a line misses the diff. */
  rejectInlineComments = false;
  baseTree: Record<string, string> = {};
  /** Each issue's Blockers by number, in the order they were linked. */
  readonly blockedByStore = new Map<number, number[]>();
  /** How many Blockers of each issue the token can't see. */
  readonly unreadableBlockers = new Map<number, number>();
  /** Each sub-issue's parent. */
  readonly parentStore = new Map<number, number>();
  /** Makes every relationship read fail, as a GitHub outage would. */
  failRelationshipReads = false;
  /** Makes the reads of a pull request's comments, times, decision, label events, and required checks fail, as a GitHub outage would. */
  failPrReads = false;
  /** Makes every link write fail, as a GitHub outage would. */
  failLinkWrites = false;
  /** Makes the list of recently updated open issues fail, as a GitHub outage would. */
  failRecentIssueReads = false;
  /** Makes the read of an issue's edit history fail, as a GitHub outage would. */
  failEditHistoryReads = false;
  private readonly scripts = new Map<RoleName, AgentHandler[]>();
  private nextNumber = 1;
  private tick = 0;

  // ----- Test setup -------------------------------------------------------

  addIssue(input: {
    title: string;
    body: string;
    labels?: readonly string[];
    issueType?: string | undefined;
    comments?: string[];
    state?: IssueState;
    closeReason?: CloseReason;
  }): number {
    const number = this.nextNumber++;
    this.issueStore.set(number, {
      number,
      title: input.title,
      body: input.body,
      labels: [...(input.labels ?? [])],
      issueType: input.issueType,
      createdAt: new Date(Date.UTC(2026, 0, number)).toISOString(),
      comments: [...(input.comments ?? [])],
      commentAuthors: (input.comments ?? []).map(() => FACTORY_AUTHOR),
      state: input.state ?? "open",
      closeReason: input.state === "closed" ? (input.closeReason ?? "completed") : undefined,
      lastEditedAt: undefined,
      renamedAt: [],
      // A person added each label that the issue starts with.
      labelEvents: (input.labels ?? []).map((label) => ({ label, actorType: "User", at: this.now() })),
    });
    return number;
  }

  /** Adds a comment that a person wrote, as `gh issue view` reports its author. A comment without `author` has none, like one from a deleted account. */
  addPersonComment(number: number, body: string, author?: string): void {
    const issue = this.issue(number);
    issue.comments.push(body);
    issue.commentAuthors.push(author);
  }

  /** Adds `label` to an issue as an account of GitHub type `actorType` did, and records the event. `undefined` is an account that is gone. */
  addIssueLabel(number: number, label: string, actorType: string | undefined): void {
    const issue = this.issue(number);
    applyEdit(issue.labels, { add: [label], remove: [] });
    issue.labelEvents.push({ label, actorType, at: this.now() });
  }

  /** Links a Blocker that the token can't see, such as one in a private repository. */
  addUnreadableBlocker(number: number): void {
    this.issue(number);
    this.unreadableBlockers.set(number, (this.unreadableBlockers.get(number) ?? 0) + 1);
  }

  addPr(input: { title: string; body: string; branch: string; author?: string; labels?: string[]; draft?: boolean; headRepository?: string }): number {
    const number = this.nextNumber++;
    this.prStore.set(number, {
      number,
      title: input.title,
      body: input.body,
      author: input.author ?? "a-person",
      branch: input.branch,
      base: "main",
      labels: [...(input.labels ?? [])],
      draft: input.draft ?? false,
      headRepository: input.headRepository ?? REPOSITORY,
      state: "OPEN",
      comments: [],
      commentRecords: [],
      reviews: [],
      reviewAuthors: [],
      reviewTimes: [],
      closedAt: undefined,
      mergedAt: undefined,
      checks: [],
      requiredChecks: [],
      approvals: [],
      closedBy: undefined,
      labelEvents: [],
    });
    return number;
  }

  /** The next time on the fake clock, one second after the last. */
  now(): string {
    return new Date(Date.UTC(2026, 0, 1, 0, 0, this.tick++)).toISOString();
  }

  private reviewUrl(number: number, position: number): string {
    return `https://example.invalid/${this.repository}/pull/${number}#pullrequestreview-${position}`;
  }

  /** Adds a review from `author`, as a person's review. Returns its URL. */
  addReview(number: number, author: string, body: string): string {
    const pr = this.pr(number);
    pr.reviews.push({ commitId: this.prView(pr).headSha, body, comments: [] });
    pr.reviewAuthors.push(author);
    pr.reviewTimes.push(this.now());
    return this.reviewUrl(number, pr.reviews.length);
  }

  /** The ids of the comments that `commentHidden` collapsed. */
  readonly collapsedComments = new Set<string>();

  /** Adds a comment from `author` to a pull request. Returns its id. */
  addComment(number: number, author: string, body: string): string {
    const pr = this.pr(number);
    const id = `comment-${number}-${pr.commentRecords.length + 1}`;
    pr.comments.push(body);
    pr.commentRecords.push({ id, author, body, createdAt: this.now(), edited: false, url: `https://example.invalid/${REPOSITORY}/pull/${number}#issuecomment-${id}` });
    return id;
  }

  /** Replaces a comment's body and marks it edited, as GitHub does when a person edits it. */
  editComment(number: number, id: string, body: string): void {
    const pr = this.pr(number);
    const index = pr.commentRecords.findIndex((comment) => comment.id === id);
    const comment = pr.commentRecords[index];
    if (comment === undefined) throw new Error(`no comment ${id} on pull request #${number}`);
    pr.commentRecords[index] = { ...comment, body, edited: true };
    pr.comments[index] = body;
  }

  /** Closes a pull request, and merges it when `merged` is true. `by` is a person unless a test says otherwise. */
  close(number: number, merged: boolean, by: PrActor = person("a-person")): void {
    const pr = this.pr(number);
    pr.state = merged ? "MERGED" : "CLOSED";
    pr.closedAt = this.now();
    pr.mergedAt = merged ? pr.closedAt : undefined;
    pr.closedBy = { actor: by, at: pr.closedAt };
  }

  /** Adds an approving review from `by`, who is a person unless a test says otherwise. */
  approve(number: number, by: PrActor = person("a-reviewer")): void {
    this.pr(number).approvals.push({ actor: by, at: this.now() });
  }

  /** Adds `label` to a pull request as `by` did, and records the event. */
  addLabel(number: number, label: string, by: PrActor): void {
    const pr = this.pr(number);
    applyEdit(pr.labels, { add: [label], remove: [] });
    pr.labelEvents.push({ label, action: "added", actor: by, at: this.now() });
  }

  /** Adds a commit to a branch, creating the branch when it doesn't exist. */
  commit(branch: string, message: string, files: Files, author = AGENT_EMAIL): void {
    const commits = this.branches.get(branch) ?? [];
    commits.push({ message, files, author });
    this.branches.set(branch, commits);
  }

  /** Queues scripted runs for a role. Each agent call takes the next one. */
  script(role: RoleName, ...handlers: AgentHandler[]): void {
    this.scripts.set(role, [...(this.scripts.get(role) ?? []), ...handlers]);
  }

  issue(number: number): FakeIssue {
    const issue = this.issueStore.get(number);
    if (issue === undefined) throw new Error(`no issue #${number}`);
    return issue;
  }

  pr(number: number): FakePr {
    const pr = this.prStore.get(number);
    if (pr === undefined) throw new Error(`no pull request #${number}`);
    return pr;
  }

  /** Returns the open pull request from `branch`, if any. */
  prForBranch(branch: string): FakePr | undefined {
    return [...this.prStore.values()].find((pr) => pr.branch === branch && pr.state === "OPEN");
  }

  /** Takes and returns the dispatches recorded so far. */
  takeDispatches(): { workflow: string; inputs: Readonly<Record<string, string>> }[] {
    return this.dispatches.splice(0);
  }

  private linked(number: number): LinkedIssue {
    const issue = this.issue(number);
    return { repository: REPOSITORY, number, title: issue.title, body: issue.body, state: issue.state, closeReason: issue.closeReason };
  }

  private throwIfReadsFail(): void {
    if (this.failRelationshipReads) throw new Error("relationship read failed");
  }

  // ----- Trees ------------------------------------------------------------

  private headSha(branch: string): string {
    return `${branch}@${this.branches.get(branch)?.length ?? 0}`;
  }

  private tree(ref: string): Record<string, string> {
    const branch = ref.includes("@") ? ref.slice(0, ref.lastIndexOf("@")) : ref;
    const count = ref.includes("@") ? Number(ref.slice(ref.lastIndexOf("@") + 1)) : Infinity;
    const tree = { ...this.baseTree };
    for (const commit of (this.branches.get(branch) ?? []).slice(0, count)) {
      for (const [path, content] of Object.entries(commit.files)) {
        // The lint rejects `delete` with a computed key.
        if (content === null) Reflect.deleteProperty(tree, path);
        else tree[path] = content;
      }
    }
    return tree;
  }

  /** The commits on `head` after `base`, where base is a head sha of the same branch or anything else (meaning the base tree). */
  private commitsBetween(base: string, head: string): Commit[] {
    const branch = head.includes("@") ? head.slice(0, head.lastIndexOf("@")) : head;
    const all = this.branches.get(branch) ?? [];
    if (base.startsWith(`${branch}@`)) {
      return all.slice(Number(base.slice(base.lastIndexOf("@") + 1)));
    }
    return all;
  }

  private prView(pr: FakePr): PrView {
    const commits = this.branches.get(pr.branch) ?? [];
    const files = [...new Set(commits.flatMap((commit) => Object.keys(commit.files)))];
    return {
      number: pr.number,
      title: pr.title,
      body: pr.body,
      author: pr.author,
      branch: pr.branch,
      headSha: this.headSha(pr.branch),
      baseRef: pr.base,
      labels: [...pr.labels],
      draft: pr.draft,
      headRepository: pr.headRepository,
      state: pr.state,
      commits: commits.map((commit) => commit.message),
      files,
    };
  }

  // ----- FactoryHost ------------------------------------------------------

  readonly issues: FactoryHost["issues"] = {
    view: async (number) => snapshot(this.issue(number)),
    list: async (label) => [...this.issueStore.values()].filter((issue) => issue.labels.includes(label)).map(snapshot),
    // The fake keeps no update times, so a higher number counts as more recently updated.
    listRecentlyUpdated: async (limit) => {
      if (this.failRecentIssueReads) throw new Error("the open issue list read failed");
      return [...this.issueStore.values()]
        .filter((issue) => issue.state === "open")
        .sort((a, b) => b.number - a.number)
        .slice(0, limit)
        .map(({ number, title, labels, issueType }) => ({ number, title, labels: [...labels], issueType }));
    },
    setBody: async (number, body) => {
      const issue = this.issue(number);
      issue.body = body;
      issue.lastEditedAt = this.now();
    },
    setTitle: async (number, title) => {
      const issue = this.issue(number);
      issue.title = title;
      issue.renamedAt.push(this.now());
    },
    editHistory: async (number) => {
      if (this.failEditHistoryReads) throw new Error("the edit history read failed");
      const issue = this.issue(number);
      return { lastEditedAt: issue.lastEditedAt, renamedAt: [...issue.renamedAt], labelEvents: issue.labelEvents.map((event) => ({ ...event })) };
    },
    setIssueType: async (number, issueType) => {
      this.issue(number).issueType = issueType;
    },
    create: async ({ title, body, labels, issueType }) => this.addIssue({ title, body, labels: [...labels], issueType }),
    comment: async (number, body) => {
      const issue = this.issue(number);
      issue.comments.push(body);
      issue.commentAuthors.push(FACTORY_AUTHOR);
    },
    close: async (number) => {
      const issue = this.issue(number);
      issue.state = "closed";
      issue.closeReason = "completed";
    },
    editLabels: async (number, edit) => {
      const issue = this.issue(number);
      // The factory's own label edits come from a bot.
      for (const label of edit.add.filter((name) => !issue.labels.includes(name))) issue.labelEvents.push({ label, actorType: "Bot", at: this.now() });
      applyEdit(issue.labels, edit);
    },
    find: async (number) => {
      this.throwIfReadsFail();
      return this.issueStore.has(number) ? this.linked(number) : undefined;
    },
    blockedBy: async (number) => {
      this.throwIfReadsFail();
      const readable: Blocker[] = (this.blockedByStore.get(number) ?? []).map((blocker) => this.linked(blocker));
      const unreadable: Blocker[] = Array.from({ length: this.unreadableBlockers.get(number) ?? 0 }, () => ({ state: "unreadable" }));
      return [...readable, ...unreadable];
    },
    blocking: async (number) => {
      this.throwIfReadsFail();
      return [...this.blockedByStore.entries()].filter(([, blockers]) => blockers.includes(number)).map(([blocked]) => this.linked(blocked));
    },
    parent: async (number) => {
      this.throwIfReadsFail();
      const parent = this.parentStore.get(number);
      return parent === undefined ? undefined : this.linked(parent);
    },
    subIssues: async (number) => {
      this.throwIfReadsFail();
      return [...this.parentStore.entries()].filter(([, parent]) => parent === number).map(([child]) => this.linked(child));
    },
    addBlockedBy: async (number, blocker) => {
      this.issue(number);
      this.issue(blocker);
      if (this.failLinkWrites) throw new Error("the link write failed");
      const blockers = this.blockedByStore.get(number) ?? [];
      // Mirrors GitHub, which refuses a Dependency that already exists.
      if (blockers.includes(blocker)) throw new Error(`#${number} is already blocked by #${blocker}`);
      blockers.push(blocker);
      this.blockedByStore.set(number, blockers);
    },
    addSubIssue: async (number, subIssue) => {
      this.issue(number);
      this.issue(subIssue);
      const current = this.parentStore.get(subIssue);
      // Mirrors GitHub: "add sub-issue" refuses an issue that has a parent unless `replace_parent` is set, and the Host has no remove or change call.
      if (current !== undefined && current !== number) {
        throw new Error(`#${subIssue} already has parent #${current}`);
      }
      this.parentStore.set(subIssue, number);
    },
  };

  readonly prs: FactoryHost["prs"] = {
    view: async (number) => this.prView(this.pr(number)),
    diff: async (number) => {
      const view = this.prView(this.pr(number));
      return view.files.map((path) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -0,0 +1,1 @@\n+changed\n`).join("");
    },
    reviewBodies: async (number) => this.pr(number).reviews.map((review) => review.body),
    reviews: async (number) => {
      const pr = this.pr(number);
      return pr.reviews.map((review, index) => ({ author: pr.reviewAuthors[index] ?? "", body: review.body, url: this.reviewUrl(number, index + 1) }));
    },
    checks: async (number) => [...this.pr(number).checks],
    postReview: async (number, review) => {
      if (this.rejectInlineComments && review.comments.length > 0) return undefined;
      const pr = this.pr(number);
      pr.reviews.push(review);
      pr.reviewAuthors.push(FACTORY_LOGIN);
      pr.reviewTimes.push(this.now());
      return this.reviewUrl(number, pr.reviews.length);
    },
    comments: async (number) => {
      if (this.failPrReads) throw new Error("the comment read failed");
      return this.pr(number).commentRecords.map((comment) => ({ ...comment }));
    },
    times: async (number): Promise<PrTimes> => {
      if (this.failPrReads) throw new Error("the time read failed");
      const pr = this.pr(number);
      return { reviewedAt: [...pr.reviewTimes], closedAt: pr.closedAt, mergedAt: pr.mergedAt };
    },
    decision: async (number): Promise<PrDecision> => {
      if (this.failPrReads) throw new Error("the decision read failed");
      const pr = this.pr(number);
      return { approvals: pr.approvals.map((approval) => ({ ...approval })), closedBy: pr.closedBy === undefined ? undefined : { ...pr.closedBy } };
    },
    labelEvents: async (number) => {
      if (this.failPrReads) throw new Error("the label event read failed");
      return this.pr(number).labelEvents.map((event) => ({ ...event }));
    },
    requiredChecks: async (number) => {
      if (this.failPrReads) throw new Error("the required check read failed");
      return [...this.pr(number).requiredChecks];
    },
    editLabels: async (number, edit) => {
      const pr = this.pr(number);
      for (const label of edit.remove.filter((name) => pr.labels.includes(name))) pr.labelEvents.push({ label, action: "removed", actor: FACTORY_ACTOR, at: this.now() });
      for (const label of edit.add.filter((name) => !pr.labels.includes(name))) pr.labelEvents.push({ label, action: "added", actor: FACTORY_ACTOR, at: this.now() });
      applyEdit(pr.labels, edit);
    },
    comment: async (number, body) => {
      this.addComment(number, FACTORY_LOGIN, body);
    },
    commentHidden: async (number, body) => {
      this.collapsedComments.add(this.addComment(number, FACTORY_LOGIN, body));
    },
    openForBranch: async (branch) => [...this.prStore.values()].filter((pr) => pr.branch === branch && pr.state === "OPEN").map((pr) => pr.number),
    create: async ({ head, base, title, body }) => {
      if (!this.pushes.some((push) => push.branch === head)) {
        throw new Error(`branch ${head} was never pushed`);
      }
      const number = this.addPr({ title, body, branch: head, author: `${APP_SLUG}[bot]` });
      this.pr(number).base = base;
    },
  };

  readonly git: FactoryHost["git"] = {
    branchAuthorEmails: async (_base, branch) => (this.branches.get(branch) ?? []).map((commit) => commit.author),
    changedPaths: async (base, head) => [...new Set(this.commitsBetween(base, head).flatMap((commit) => Object.keys(commit.files)))],
    commitMessages: async (base, head) => this.commitsBetween(base, head).map((commit) => commit.message),
    mergeBase: async () => "base",
    revision: (ref): RevisionReader => ({
      readFile: async (path) => this.tree(ref)[path],
      list: async (dir) => {
        const prefix = dir.endsWith("/") ? dir : `${dir}/`;
        const names = Object.keys(this.tree(ref))
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length).split("/")[0] ?? "");
        return [...new Set(names)].sort();
      },
    }),
    commitFiles: async (branch, message, files) => {
      this.commit(branch, message, files);
    },
    squash: async (base, ref, message) => {
      const kept = (this.branches.get(ref) ?? []).length - this.commitsBetween(base, ref).length;
      const commits = this.branches.get(ref) ?? [];
      const files = Object.assign({}, ...commits.slice(kept).map((commit) => commit.files)) as Files;
      this.branches.set(ref, [...commits.slice(0, kept), { message, files, author: AGENT_EMAIL }]);
    },
    push: async (localRef, branch) => {
      this.pushes.push({ localRef, branch });
      if (localRef !== branch) {
        // An address round: its commits land on the pull request's branch.
        const commits = this.branches.get(localRef) ?? [];
        this.branches.set(branch, [...(this.branches.get(branch) ?? []), ...commits]);
        this.branches.delete(localRef);
      }
    },
  };

  readonly agent: FactoryHost["agent"] = {
    runForText: async (request, tag) => {
      const reply: unknown = await this.run(request);
      const text = String(reply);
      const match = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(text);
      if (match === null) throw new Error(`the agent's output has no <${tag}> tag`);
      return { output: (match[1] ?? "").trim() };
    },
    runForCommits: async (request) => {
      const before = this.commitCount();
      const reply: unknown = await this.run(request);
      return { commits: this.commitCount() - before, stdout: String(reply) };
    },
    runForObject: async <T>(request: AgentRequest, _tag: string, schema: ZodType<T>) => {
      const reply = await this.run(request);
      return { output: schema.parse(reply) };
    },
  };

  async dispatch(workflow: string, inputs: Readonly<Record<string, string>>): Promise<void> {
    this.dispatches.push({ workflow, inputs });
  }

  async sleep(): Promise<void> {}

  private commitCount(): number {
    return [...this.branches.values()].reduce((total, commits) => total + commits.length, 0);
  }

  private async run(request: AgentRequest): Promise<AgentReply> {
    this.agentCalls.push(request);
    const handler = this.scripts.get(request.role)?.shift();
    if (handler === undefined) {
      throw new Error(`no scripted run left for the ${request.role}`);
    }
    return handler(request, this);
  }
}

function snapshot(issue: FakeIssue): Issue {
  // Copy every field and drop six, so that a field added to `FakeIssue` later isn't lost here.
  const copy = { ...issue, labels: [...issue.labels], comments: issue.comments.map((body, index) => ({ body, author: issue.commentAuthors[index] })) };
  Reflect.deleteProperty(copy, "commentAuthors");
  Reflect.deleteProperty(copy, "state");
  Reflect.deleteProperty(copy, "closeReason");
  Reflect.deleteProperty(copy, "lastEditedAt");
  Reflect.deleteProperty(copy, "renamedAt");
  Reflect.deleteProperty(copy, "labelEvents");
  return copy;
}

function applyEdit(labels: string[], edit: Edit): void {
  for (const name of edit.remove) {
    const index = labels.indexOf(name);
    if (index >= 0) labels.splice(index, 1);
  }
  for (const name of edit.add) {
    if (!labels.includes(name)) labels.push(name);
  }
}
