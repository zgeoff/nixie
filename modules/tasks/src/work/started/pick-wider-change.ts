import { isGiven } from '../choice/is-given.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import type { SettingFacts } from '../definition/types.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import { pickThreadHolds } from './pick-thread-holds.ts';

export interface WiderChange {
  readonly actions: string[];
  readonly skills: string[];
  readonly context: ('persona' | 'memory')[];
}

// What a change newly gives a task that the thread which asks was not given itself, or null when that
// is nothing. What the task already had stays its own.
export function pickWiderChange(
  before: WholeDefinition,
  after: WholeDefinition,
  withheld: readonly string[],
  facts: Pick<SettingFacts, 'tools' | 'triggers' | 'settingTools'>,
): WiderChange | null {
  const holds = pickThreadHolds(withheld, after, facts);

  if (holds === null) {
    return null;
  }

  const had = pickGivenChoice(before, facts.settingTools);
  const has = pickGivenChoice(after, facts.settingTools);

  const held = new Set(holds.actions?.map((action) => action.name));
  const toolNames = new Map(facts.tools.map((tool) => [tool.operation, tool.name]));

  const actions = [...toolNames.keys(), ...facts.triggers]
    .filter((name) => isGiven(has, name) && !isGiven(had, name) && !held.has(name))
    .map((name) => toolNames.get(name) ?? name);

  const skills = after.skills.filter(
    (skill) => !before.skills.includes(skill) && !holds.skills.includes(skill),
  );

  // Memory comes into a task's context with no tool of its own, so its tools don't tell of it.
  const context = (['persona', 'memory'] as const).filter(
    (part) => after.context[part] && !before.context[part] && !holds.context[part],
  );

  const count = actions.length + skills.length + context.length;

  return count === 0 ? null : { actions, skills, context };
}
