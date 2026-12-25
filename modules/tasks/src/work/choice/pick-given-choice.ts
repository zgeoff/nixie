import type { TaskDefinition } from '../state/stored-definition.ts';
import type { SettingTools } from '../types.ts';
import { pickActionNames } from './pick-action-names.ts';

// What a task may use, by its list of tools and by its other settings.
export interface GivenChoice {
  // null for all that a task may hold.
  readonly names: readonly string[] | null;

  // What the task lacks whatever the names say.
  readonly without: readonly string[];
}

// The names a task was given, with the tools that its memory and its skills bring, and without those of
// the memory or the skills that it lacks. An empty list is a choice of none, so memory adds nothing to it.
export function pickGivenChoice(
  definition: Pick<TaskDefinition, 'actions' | 'context' | 'skills'>,
  tools: SettingTools,
): GivenChoice {
  const names = pickActionNames(definition);
  const hasMemory = definition.context.memory;
  const hasSkills = definition.skills.length > 0;

  return {
    names:
      names === null
        ? null
        : [
            ...new Set([
              ...names,
              ...(hasMemory && names.length > 0 ? tools.memoryReads : []),
              ...(hasSkills ? tools.skillReads : []),
            ]),
          ],
    without: [
      ...(hasMemory ? [] : [...tools.memoryReads, ...tools.memoryWrites]),
      ...(hasSkills ? [] : tools.skillReads),
    ],
  };
}
