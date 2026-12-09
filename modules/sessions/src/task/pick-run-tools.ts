import type { DefinitionVersion } from '@heynixie/tasks/task';
import { selfNoteToolNames } from '@heynixie/tasks/task';
import { match } from 'ts-pattern';
import type { SkillToolOptions } from './pick-skill-tools';
import { pickSkillTools } from './pick-skill-tools';
import type { SandboxRunnerOptions } from './sandbox-runner-options';

export type RunToolOptions = SkillToolOptions & Pick<SandboxRunnerOptions, 'memoryReadTools'>;

// A version with memory read or the self-note grant gets the memory read tools, and the grant adds
// the 4 self-note write tools. Each tool its list names stays, as it does at memory read.
export function pickRunTools(
  version: Pick<DefinitionVersion, 'memory' | 'tools' | 'skills'>,
  options: RunToolOptions,
): readonly string[] {
  const picked = pickSkillTools(version, options);
  const listed = picked.listed;
  const skillTools = picked.skillTools;

  return match(version.memory)
    .with('none', () => [...new Set([...listed, ...skillTools])])
    .with('read', () => [...new Set([...listed, ...options.memoryReadTools, ...skillTools])])
    .with('self_notes', () => [
      ...new Set([...listed, ...options.memoryReadTools, ...selfNoteToolNames, ...skillTools]),
    ])
    .exhaustive();
}
