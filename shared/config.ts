// The shape of the repository config: everything the factory needs to know
// about one repository. The base never imports a repository's config directly.
// The command-line entry point (run.ts) loads it and passes it to each job, and
// tests pass a fixture config instead.

import type { KeyedStep } from "../spec/prototype-steps/runner.ts";
import type { TrustEntry } from "./trust.ts";

/** Reads files from one revision of the repository. */
export interface RevisionReader {
  /** Returns the file at `path` in this revision, or undefined when it doesn't exist. */
  readFile(path: string): Promise<string | undefined>;
  /** Lists the entries directly under `dir` (names only, no trailing slash). */
  list(dir: string): Promise<string[]>;
}

/** A door rule's answer: one-way with a reason, or nothing. A rule can never lower a door. */
export type DoorVerdict = { readonly door: "one-way"; readonly reason: string } | undefined;

export interface DoorRuleInput {
  /** The pull request's merge base. */
  readonly base: RevisionReader;
  /** The pull request's head. */
  readonly head: RevisionReader;
  /** The paths the pull request changes. */
  readonly paths: readonly string[];
}

export type DoorRule = (input: DoorRuleInput) => Promise<DoorVerdict> | DoorVerdict;

/**
 * Protected paths. Each entry is a glob: `*` matches within one path segment,
 * `**` matches across segments, and an entry that ends with `/` matches every
 * path under that directory.
 */
export interface PathTiers {
  /** The agent never changes these. A push that touches one is refused. */
  readonly neverEdit: readonly string[];
  /** The agent may change these, but the pull request goes to a person and is one-way. */
  readonly humanReview: readonly string[];
}

export type ScopeResult = { readonly scope: string } | { readonly error: string };

export interface SpecCheckInput {
  /** The whole spec text. */
  readonly spec: string;
  /** The paths the spec's `## Files` section lists. */
  readonly files: readonly string[];
  /** The one scope the files map to. */
  readonly scope: string;
  /** The default branch, as the specifier saw it. */
  readonly base: RevisionReader;
}

export interface RepoConfig {
  /** PROTOTYPE (#422): replacement Steps by Job, then by the name of the Step that each one replaces. */
  readonly prototypeSteps?: Readonly<Record<string, Readonly<Record<string, KeyedStep>>>>;
  /** The branch that agent branches start from and pull requests target. */
  readonly defaultBranch: string;
  readonly tiers: PathTiers;
  /** Deterministic door rules. Any rule that answers one-way makes the pull request one-way. */
  readonly doorRules: readonly DoorRule[];
  /**
   * Files that the implement publish job, which runs no model, adds to the
   * agent's branch in one extra commit before it pushes: bookkeeping that the
   * repository needs but that agents never write, such as release files for
   * a new component. The never-edit check runs on the agent's own diff first,
   * so an agent that writes one of these files is still refused. Returns an
   * empty object when nothing needs adding.
   */
  scaffold(input: DoorRuleInput): Promise<Readonly<Record<string, string>>> | Readonly<Record<string, string>>;
  /** The commands an agent runs before it finishes. */
  readonly verifyCommands: readonly string[];
  /** Maps changed paths to one Conventional Commit scope, or explains why it can't. */
  prScope(paths: readonly string[]): ScopeResult;
  /**
   * Maps an Issue type name, such as `Bug`, to a Conventional Commit type,
   * such as `fix`. The first rule that matches wins. Labels never count
   * (R-FACTORY-004).
   */
  readonly commitTypes: readonly (readonly [issueType: string, commitType: string])[];
  /** The type for an issue whose Issue type no rule maps, or undefined to refuse such an issue. */
  readonly defaultCommitType: string | undefined;
  /** Labels that order the implement queue, most urgent first. */
  readonly priorityLabels: readonly string[];
  /** The CI workflows whose results the reviewer reads before it judges the spec axis. */
  readonly reviewChecks: {
    readonly workflows: readonly string[];
    /** How long the review waits for those workflows to finish. */
    readonly timeoutSeconds: number;
  };
  readonly spec: {
    /**
     * Maps an Issue type name to a spec template, a file under
     * `prompts/spec-templates/`. The first rule that matches wins, and an
     * issue that no rule matches gets the full template. Labels never count
     * (R-FACTORY-004).
     */
    readonly templates: readonly (readonly [issueType: string, template: string])[];
    /** The fixed acceptance criteria that end every spec for `scope`, in order. */
    finalCriteria(scope: string): readonly string[];
    /** The extra `##` sections that this spec must have (for example, for a new component). */
    extraSections(input: SpecCheckInput): Promise<readonly string[]> | readonly string[];
    /** Other repository rules the spec breaks, one message each. */
    extraProblems(input: SpecCheckInput): Promise<readonly string[]> | readonly string[];
  };
  /** Repository text that the prompts include. */
  readonly promptContext: {
    /** Where the rules live and how to read them. */
    readonly standards: string;
    /** How tests are written and run here. */
    readonly testing: string;
    /** What counts as a breaking change. */
    readonly breaking: string;
    /** What makes a pull request one-way, for the reviewer. */
    readonly door: string;
    /** The repository's extra spec rules and sections, for the specifier. */
    readonly specRules: string;
  };
  /**
   * The Rung of each Slice that this config holds above Rung 1. A Slice with no
   * entry is at Rung 1. The base limits each entry (R-FACTORY-008).
   */
  readonly trust?: readonly TrustEntry[];
}
