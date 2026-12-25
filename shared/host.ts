// The factory host: the one seam through which every flow reaches GitHub, the
// agent runner, and git. The real host (real-host.ts) uses the GitHub CLI, the
// Sandcastle runner, and git. Tests use a fake host that keeps issues, pull
// requests, and branches in memory.

import type { ZodType } from "zod";
import type { RevisionReader } from "./config.ts";
import type { Issue } from "./issue.ts";
import type { Edit } from "./lifecycle.ts";
import type { Permissions } from "./permissions.ts";
import type { RoleName, Setting } from "./role.ts";

/** One agent invocation, with its role's setting and permissions already resolved. */
export interface AgentRequest {
  readonly role: RoleName;
  readonly situation: string;
  readonly setting: Setting;
  readonly permissions: Permissions;
  readonly prompt: string;
  /** The name that shows in the run log. */
  readonly name: string;
  /** Signals that end the run early. */
  readonly completionSignals?: readonly string[];
  /** Seconds of silence before the run fails. */
  readonly idleTimeoutSeconds?: number;
  /**
   * The directory to run in. Use a trusted checkout, never the code under
   * review, because the agent runtime loads hooks and settings from it.
   */
  readonly cwd?: string;
  /** Untrusted directories the agent may read and edit besides `cwd`. */
  readonly addDirs?: readonly string[];
  /** The run's own directory, its input files, and its Skills (R-FACTORY-006). */
  readonly workspace?: RunWorkspace;
}

/**
 * A run's own directory, outside the checkout. The host writes each input to
 * `<dir>/input/<name>` and gives the agent only the Skills named here, so an
 * agent with a workspace loads no other Skill (R-FACTORY-006).
 */
export interface RunWorkspace {
  readonly dir: string;
  /** The files the agent reads, keyed by file name. */
  readonly inputs: Readonly<Record<string, string>>;
  /** The Skills that the role's Role contract names, as `<plugin>:<skill>`. */
  readonly skills: readonly string[];
}

export interface PrView {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly author: string;
  readonly branch: string;
  readonly headSha: string;
  readonly baseRef: string;
  readonly labels: readonly string[];
  readonly draft: boolean;
  /** "owner/name" of the head repository. */
  readonly headRepository: string;
  readonly state: "OPEN" | "CLOSED" | "MERGED";
  /** Each commit's full message, oldest first. */
  readonly commits: readonly string[];
  /** The paths the pull request changes. */
  readonly files: readonly string[];
}

export type CheckBucket = "pass" | "fail" | "pending" | "skipping" | "cancel";

export interface CheckResult {
  readonly name: string;
  readonly workflow: string;
  readonly bucket: CheckBucket;
  readonly link: string;
}

export interface InlineComment {
  readonly path: string;
  readonly line: number;
  readonly side: "RIGHT";
  readonly body: string;
}

export interface ReviewPost {
  readonly commitId: string;
  readonly body: string;
  readonly comments: readonly InlineComment[];
}

/** One comment on a pull request. */
export interface PrComment {
  /** The comment's node id, which stays the same when someone edits it. */
  readonly id: string;
  /** The author's login, as REST spells it: a bot ends in `[bot]`. Empty when the account is gone. */
  readonly author: string;
  readonly body: string;
  /** An ISO 8601 time. */
  readonly createdAt: string;
  /** Whether anyone edited the comment after it was created. */
  readonly edited: boolean;
  /** The comment's web address, which a later record can link to. */
  readonly url: string;
}

/** The account behind an action on a pull request. */
export interface PrActor {
  /** The login, as REST spells it: a bot ends in `[bot]`. Empty when the account is gone. */
  readonly login: string;
  /** True for a person's account. A bot, an app, and a deleted account aren't a person. */
  readonly person: boolean;
}

/** One review on a pull request. */
export interface PrReview {
  /** The author's login, as REST spells it: a bot ends in `[bot]`. Empty when the account is gone. */
  readonly author: string;
  readonly body: string;
  /** The review's web address, which a later record can link to. */
  readonly url: string;
}

/** What a person did to settle a closed pull request: the approving reviews and the close or merge. */
export interface PrDecision {
  /** The reviews that approve, oldest first, whoever wrote them. */
  readonly approvals: readonly { readonly actor: PrActor; readonly at: string }[];
  /** Who merged the pull request, or who closed it without merging. Undefined while it's open. */
  readonly closedBy: { readonly actor: PrActor; readonly at: string } | undefined;
}

/** One time that someone added or removed a label on a pull request. */
export interface LabelEvent {
  readonly label: string;
  readonly action: "added" | "removed";
  readonly actor: PrActor;
  /** An ISO 8601 time. */
  readonly at: string;
}

/** When the review, close, and merge actions happened on a pull request. Each time is ISO 8601. */
export interface PrTimes {
  /** The submission time of each review, oldest first. */
  readonly reviewedAt: readonly string[];
  /** Undefined while the pull request is open. */
  readonly closedAt: string | undefined;
  /** Undefined unless the pull request merged. */
  readonly mergedAt: string | undefined;
}

/** Whether an issue is open or closed. */
export type IssueState = "open" | "closed";

/** How a closed issue closed. "other" covers a closed issue that records no known reason. */
export type CloseReason = "completed" | "not_planned" | "duplicate" | "other";

/** An issue at the other end of a Dependency or a sub-issue link. */
export interface LinkedIssue {
  /** "owner/name". The reads accept a link to another repository; the writes stay within this one. */
  readonly repository: string;
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly state: IssueState;
  /** How the issue closed, or undefined while it's open. */
  readonly closeReason: CloseReason | undefined;
}

/** A Blocker that the factory's token can't see, so it reads nothing but the link. */
export interface UnreadableBlocker {
  readonly state: "unreadable";
}

export type Blocker = LinkedIssue | UnreadableBlocker;

/** An open issue as the specifier's list of other open issues shows it: no body and no comments. */
export interface OpenIssueSummary {
  readonly number: number;
  readonly title: string;
  readonly labels: readonly string[];
  /** The name of the issue's Issue type, or undefined when it has none. */
  readonly issueType: string | undefined;
}

/** One time that someone added a label to an issue. */
export interface IssueLabelEvent {
  readonly label: string;
  /** GitHub's `__typename` for the actor, such as `User` or `Bot`. Undefined when the account is gone. */
  readonly actorType: string | undefined;
  /** An ISO 8601 time. */
  readonly at: string;
}

/** What the claim job needs to tell whether anyone edited an issue after a person queued it. */
export interface IssueEditHistory {
  /** When someone last edited the body, or undefined when nobody did. A title rename doesn't set it. */
  readonly lastEditedAt: string | undefined;
  /** The time of each title rename. */
  readonly renamedAt: readonly string[];
  /** Each label add, oldest first. */
  readonly labelEvents: readonly IssueLabelEvent[];
}

export interface FactoryHost {
  /** The repository, as "owner/name". */
  readonly repository: string;
  /** The slug of the GitHub App that pushes the factory's branches and opens its pull requests. */
  readonly appSlug: string;
  readonly issues: {
    view(number: number): Promise<Issue>;
    /** Lists open issues that carry `label`. */
    list(label: string): Promise<Issue[]>;
    /** Lists up to `limit` open issues, the most recently updated first. Throws when the list can't be read. */
    listRecentlyUpdated(limit: number): Promise<OpenIssueSummary[]>;
    setBody(number: number, body: string): Promise<void>;
    /** Replaces the issue's title. */
    setTitle(number: number, title: string): Promise<void>;
    /** Sets the issue's Issue type to the one named `issueType`. */
    setIssueType(number: number, issueType: string): Promise<void>;
    /**
     * Opens an issue with `labels` and, when `issueType` is set, that Issue type.
     * Creates any factory label the repository lacks. Returns its number.
     */
    create(input: { readonly title: string; readonly body: string; readonly labels: readonly string[]; readonly issueType?: string | undefined }): Promise<number>;
    comment(number: number, body: string): Promise<void>;
    /** Closes the issue as completed. */
    close(number: number): Promise<void>;
    /** Applies a label edit, creating any factory label the repository lacks. */
    editLabels(number: number, edit: Edit): Promise<void>;
    /**
     * Returns issue `number` as the far end of a link, or undefined when this repository has no issue with that number.
     * A pull request counts as no issue. Throws when the read fails.
     */
    find(number: number): Promise<LinkedIssue | undefined>;
    /** Returns the issue's body edits, title renames, and label adds. Throws when the read fails. */
    editHistory(number: number): Promise<IssueEditHistory>;
    /** Returns the issue's Blockers. Throws when the list can't be read. A Blocker that the token can't see comes back unreadable. */
    blockedBy(number: number): Promise<Blocker[]>;
    /** Returns the issues that wait for this issue through a Dependency. */
    blocking(number: number): Promise<LinkedIssue[]>;
    /** Returns the issue's parent, or undefined when it has none. Throws when the parent can't be read. */
    parent(number: number): Promise<LinkedIssue | undefined>;
    /** Returns the issue's direct sub-issues. */
    subIssues(number: number): Promise<LinkedIssue[]>;
    /**
     * Adds a Dependency: `number` waits for `blocker`. Both issues are in this repository.
     * The host offers no call that removes or changes a link (R-FACTORY-005).
     */
    addBlockedBy(number: number, blocker: number): Promise<void>;
    /**
     * Adds `subIssue` as a sub-issue of `number`. Both issues are in this repository.
     * The host offers no call that removes or changes a link (R-FACTORY-005).
     */
    addSubIssue(number: number, subIssue: number): Promise<void>;
  };
  readonly prs: {
    view(number: number): Promise<PrView>;
    diff(number: number): Promise<string>;
    /** The bodies of the reviews posted so far. */
    reviewBodies(number: number): Promise<string[]>;
    /** The reviews posted so far, oldest first, with each author and web address. Throws when the read fails. */
    reviews(number: number): Promise<PrReview[]>;
    /** The pull request's check runs right now. */
    checks(number: number): Promise<CheckResult[]>;
    /** Posts a review. Returns the posted review's URL, or undefined when GitHub rejects it. */
    postReview(number: number, review: ReviewPost): Promise<string | undefined>;
    /** The pull request's comments, oldest first. Throws when the read fails. */
    comments(number: number): Promise<PrComment[]>;
    /** The times of the pull request's review, close, and merge actions. Throws when the read fails. */
    times(number: number): Promise<PrTimes>;
    /** The approving reviews and the close or merge, with their actors and times. Throws when the read fails. */
    decision(number: number): Promise<PrDecision>;
    /** Each label add and remove on the pull request, oldest first. Throws when the read fails. */
    labelEvents(number: number): Promise<LabelEvent[]>;
    /** The checks that branch protection requires, as they stand on the head commit. Throws when the read fails. */
    requiredChecks(number: number): Promise<CheckResult[]>;
    editLabels(number: number, edit: Edit): Promise<void>;
    comment(number: number, body: string): Promise<void>;
    /**
     * Posts a comment, then collapses it as outdated, so the page shows a one-line "hidden" stub and no blank entry.
     * The comment stays posted and readable through `comments`. A failure to collapse it doesn't throw.
     */
    commentHidden(number: number, body: string): Promise<void>;
    /** The numbers of the open pull requests from `branch`. */
    openForBranch(branch: string): Promise<number[]>;
    /** Opens a pull request with the push credential, so its workflows run. */
    create(input: { readonly head: string; readonly base: string; readonly title: string; readonly body: string }): Promise<void>;
  };
  readonly git: {
    /** The author emails of the commits on `branch` that `base` lacks. Empty when the branch doesn't exist. */
    branchAuthorEmails(base: string, branch: string): Promise<string[]>;
    /** The paths that differ between `base` and `head` (three-dot). A rename lists both its old and its new path. */
    changedPaths(base: string, head: string): Promise<string[]>;
    /** The full messages of the commits in `base..head`. */
    commitMessages(base: string, head: string): Promise<string[]>;
    mergeBase(a: string, b: string): Promise<string>;
    revision(ref: string): RevisionReader;
    /** Adds one commit to local `branch` that writes `files` (path to content) on top of its tree. */
    commitFiles(branch: string, message: string, files: Readonly<Record<string, string>>): Promise<void>;
    /** Replaces the commits in `base..ref` with one commit that has `message` and the same tree. */
    squash(base: string, ref: string, message: string): Promise<void>;
    /** Pushes `localRef` to `branch` on the remote with the push credential. */
    push(localRef: string, branch: string): Promise<void>;
  };
  readonly agent: {
    /** Runs the agent and returns the text inside `<tag>...</tag>` from its output. */
    runForText(request: AgentRequest, tag: string): Promise<{ readonly output: string }>;
    /** Runs the agent and returns the number of commits it made and its output. */
    runForCommits(request: AgentRequest): Promise<{ readonly commits: number; readonly stdout: string }>;
    /** Runs the agent and returns the JSON inside `<tag>...</tag>`, validated against `schema`. */
    runForObject<T>(request: AgentRequest, tag: string, schema: ZodType<T>): Promise<{ readonly output: T }>;
  };
  /** Starts a workflow on the default branch. */
  dispatch(workflow: string, inputs: Readonly<Record<string, string>>): Promise<void>;
  /** Waits. The fake host returns at once. */
  sleep(seconds: number): Promise<void>;
}
