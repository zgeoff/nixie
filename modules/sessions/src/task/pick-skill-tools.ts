import { jobSkillToolNames } from '@heynixie/tasks/task';
import { findHeldToolName } from '@heynixie/tools/names';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

export type SkillToolOptions = Pick<SandboxRunnerOptions, 'skillMountTools' | 'skillMountToolsOff'>;

interface SkillListRun {
  readonly tools: readonly string[];
  readonly skills: readonly string[];
}

interface SkillRunTools {
  readonly listed: readonly string[];
  readonly skillTools: readonly string[];
}

// A run that lists skills gets the skill tools and each mount tool that is on, and loses a mount
// tool that is off, which its list may hold from a start that had it on.
export function pickSkillTools(run: SkillListRun, options: SkillToolOptions): SkillRunTools {
  if (run.skills.length === 0) {
    return { listed: run.tools, skillTools: [] };
  }

  return {
    listed: run.tools.filter((tool) => findHeldToolName(tool, options.skillMountToolsOff) === null),
    skillTools: [...jobSkillToolNames, ...options.skillMountTools],
  };
}
