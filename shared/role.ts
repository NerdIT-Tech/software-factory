// The factory roles: which model each one runs on, and which credential they share.
// The workflows decide what starts a role, and shared/manifest.ts which job holds the credential.
//
// Change a model, an effort level, or a spend limit here and nowhere else.
// When a role costs too much, lower its effort before you switch its model.

/** The only secret that an agent job may hold. */
export const AGENT_CREDENTIAL = "CLAUDE_CODE_OAUTH_TOKEN";
/** The environment that holds the agent credential. */
export const AGENT_ENVIRONMENT = "factory-agent";
/** The environment that holds the push credential. */
export const PUSH_ENVIRONMENT = "factory-publish";

const MODELS = {
  sonnet: "claude-sonnet-5-5",
} as const;
type Model = (typeof MODELS)[keyof typeof MODELS];

type Effort = "low" | "medium" | "high";

interface Limits {
  /** Stop one agent invocation after this many agentic turns. */
  readonly maxTurns: number;
  /** Stop one agent invocation once its estimated spend reaches this many US dollars. */
  readonly maxBudgetUsd: number;
}

export interface Setting {
  readonly model: Model;
  readonly effort: Effort;
  readonly limits: Limits;
}

// The limits are starting points. They apply to one invocation, not a whole
// run, and spend can pass a cap slightly. Tune them after about ten real runs.
const sonnetHigh = (limits: Limits): Setting => ({ model: MODELS.sonnet, effort: "high", limits });
const sonnetMedium = (limits: Limits): Setting => ({ model: MODELS.sonnet, effort: "medium", limits });

const SMALL: Limits = { maxTurns: 40, maxBudgetUsd: 3 };
const LARGE: Limits = { maxTurns: 150, maxBudgetUsd: 15 };

/** Each role's setting for each of its situations. Most roles have only "default". */
const SETTINGS = {
  specifier: { default: sonnetHigh(SMALL) },
  implementer: { default: sonnetHigh(LARGE) },
  // The first review gets more effort than the reviews after a fix.
  reviewer: { first: sonnetHigh(SMALL), followup: sonnetMedium({ maxTurns: 30, maxBudgetUsd: 2 }) },
  addresser: { default: sonnetMedium({ maxTurns: 30, maxBudgetUsd: 1 }) },
} as const satisfies Record<string, Readonly<Record<string, Setting>>>;

export type RoleName = keyof typeof SETTINGS;

/** Returns the model and effort for a role in a situation. Throws when the role has no such situation. */
export function settingFor(role: RoleName, situation = "default"): Setting {
  const settings: Readonly<Record<string, Setting>> = SETTINGS[role];
  const setting = settings[situation];
  if (setting === undefined) {
    throw new Error(`role ${role} has no situation "${situation}"`);
  }
  return setting;
}
