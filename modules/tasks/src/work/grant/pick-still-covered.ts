import type { WholeDefinition } from '../state/stored-definition.ts';
import type { TaskRules } from '../types.ts';
import { pickSharedReach } from './pick-shared-reach.ts';

// What is left of what the user's rules covered, once a task has only what it has now. The rules for a
// tool or a place go when the task loses it, so one that it gets back is new again.
export function pickStillCovered(
  covered: WholeDefinition,
  now: WholeDefinition,
  collectWiderPlaces: TaskRules['collectWiderPlaces'],
): WholeDefinition {
  return {
    ...covered,
    ...pickSharedReach(covered, now, collectWiderPlaces),
    context: { ...covered.context, memory: covered.context.memory && now.context.memory },
    skills: now.skills.length === 0 ? [] : covered.skills,
  };
}
