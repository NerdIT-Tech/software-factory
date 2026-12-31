// The role runner: turns "run this role in this situation" into an agent
// request with the role's model, effort, spend limits, and permissions. Every
// flow starts an agent through here, so no flow picks a model on its own.

import type { RepoConfig } from "./config.ts";
import type { AgentRequest, RunWorkspace } from "./host.ts";
import { permissionsFor, type Access } from "./permissions.ts";
import { settingFor, type RoleName } from "./role.ts";
import { contractSkills } from "./prompt.ts";

export interface RoleRun {
  readonly role: RoleName;
  /** The role's situation, such as "first" for a reviewer. Defaults to "default". */
  readonly situation?: string;
  readonly access: Access;
  readonly prompt: string;
  readonly name: string;
  readonly completionSignals?: readonly string[];
  readonly idleTimeoutSeconds?: number;
  readonly cwd?: string;
  readonly addDirs?: readonly string[];
  /** The run's directory and input files. The Skills come from the role's Role contract. */
  readonly workspace?: Omit<RunWorkspace, "skills">;
}

export function agentRequest(config: RepoConfig, run: RoleRun): AgentRequest {
  const { access, situation = "default", workspace, ...rest } = run;
  return {
    ...rest,
    situation,
    setting: settingFor(run.role, situation),
    permissions: permissionsFor(access, config.tiers),
    ...(workspace === undefined ? {} : { workspace: { ...workspace, skills: contractSkills(run.role) } }),
  };
}
