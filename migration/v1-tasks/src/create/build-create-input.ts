import type { TaskWait } from '../schedule/pick-wait-input';
import type { PlannedTask } from '../types';
import type { GivenSettings } from './pick-given-settings';

export interface CreateFacts {
  readonly name: string;

  // The operations it is given, always named, since a task given no list gets every tool that a task may
  // use.
  readonly actions: readonly string[];
  readonly wait: TaskWait | null;
  readonly given: GivenSettings;
}

// What tasks.create takes for a v1 definition. A setting at v2's own default is left out.
export function buildCreateInput(task: PlannedTask, facts: CreateFacts): Record<string, unknown> {
  const given = facts.given;
  const hasWholeContext = task.context.persona && task.context.memory;

  const context = {
    ...(task.context.persona ? {} : { persona: false }),
    ...(task.context.memory ? {} : { memory: false }),
  };

  return {
    name: facts.name,
    brief: task.brief,
    actions: facts.actions,
    ...(given.model === null ? {} : { model: given.model }),
    ...(given.skills.length === 0 ? {} : { skills: given.skills }),
    ...(facts.wait === null ? {} : { when: facts.wait }),
    report: task.report,
    ...(task.hasOwnNotes ? { ownNotes: true } : {}),
    ...(task.isOngoing ? { ongoing: true } : {}),
    ...(hasWholeContext ? {} : { context }),
    ...(Object.keys(task.limits).length === 0 ? {} : { limits: task.limits }),
  };
}
