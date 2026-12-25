import type { TaskTool } from '../../types.ts';
import { isGiven } from '../choice/is-given.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import type { SettingTools, TaskRules } from '../types.ts';

export interface GivenFacts {
  readonly tools: readonly TaskTool[];
  readonly settingTools: SettingTools;
  readonly collectWiderPlaces: TaskRules['collectWiderPlaces'];
}

// Whether a change gives a task a tool or a place that it did not have, which the user's rules may ask
// about.
export function isGivenMore(
  before: WholeDefinition,
  after: WholeDefinition,
  facts: GivenFacts,
): boolean {
  const had = pickGivenChoice(before, facts.settingTools);
  const has = pickGivenChoice(after, facts.settingTools);

  // A tool that is away can be named too, and comes back as the task's.
  const operations = [
    ...facts.tools.map((tool) => tool.operation),
    ...(after.actions ?? [])
      .filter((action) => action.source !== 'trigger')
      .map((action) => action.name),
  ];

  return (
    operations.some((operation) => isGiven(has, operation) && !isGiven(had, operation)) ||
    facts.collectWiderPlaces(after.places, before.places).length > 0
  );
}
