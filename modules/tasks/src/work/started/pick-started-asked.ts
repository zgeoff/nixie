import { isCovered } from '../choice/is-covered.ts';
import { isGiven } from '../choice/is-given.ts';
import { isNamedOnly } from '../choice/is-named-only.ts';
import { pickGivenChoice } from '../choice/pick-given-choice.ts';
import { pickTaskAccounts } from '../choice/pick-task-accounts.ts';
import { pickTaskChoice } from '../choice/pick-task-choice.ts';
import { KEPT_AREAS } from '../constants.ts';
import type { AskedSettings, SettingFacts } from '../definition/types.ts';
import type { TaskContext, TaskRules } from '../types.ts';
import type { Holdings } from './pick-held-by-both.ts';

interface WiderRefusal {
  readonly kind: 'wider-than-starter';
  readonly actions: string[];
  readonly places: string[];
  readonly skills: string[];
  readonly accounts: string[];
  readonly context: ('persona' | 'memory')[];

  // The skills that the starter could give, beside one that it lacks.
  readonly heldSkills: string[];
}

export type StartedAsked =
  | { readonly kind: 'asked'; readonly asked: AskedSettings }
  | { readonly kind: 'refused'; readonly refusal: WiderRefusal };

interface Started {
  readonly asked: AskedSettings;
  readonly facts: SettingFacts;
}

// What a task that another one starts is given: what the call names, as far as the starter holds it. For
// its tools, places, persona and memory, it gets what the starter holds where the call says nothing.
export function pickStartedAsked(
  started: Started,
  holds: Holdings,
  collectWiderPlaces: TaskRules['collectWiderPlaces'],
): StartedAsked {
  const asked = started.asked;
  const facts = started.facts;
  const skills = (asked.skills ?? []).filter((skill) => !holds.skills.includes(skill));

  const wider: WiderRefusal = {
    kind: 'wider-than-starter',
    actions: collectWiderActions(asked, facts, holds),
    places: [...collectWiderPlaces(asked.places ?? [], holds.places)],
    skills,
    accounts: collectWiderAccounts(asked, facts, holds),
    context: (['persona', 'memory'] as const).filter(
      (part) => asked.context?.[part] === true && !holds.context[part],
    ),
    heldSkills: skills.length === 0 ? [] : [...holds.skills],
  };

  const count =
    wider.actions.length +
    wider.places.length +
    wider.skills.length +
    wider.accounts.length +
    wider.context.length;

  if (count > 0) {
    return { kind: 'refused', refusal: wider };
  }

  const context = {
    persona: holds.context.persona && asked.context?.persona !== false,
    memory: holds.context.memory && asked.context?.memory !== false,
  };

  return {
    kind: 'asked',
    asked: {
      ...asked,
      actions: asked.actions ?? pickInherited(facts, holds, context),
      places: asked.places ?? (asked.actions === undefined ? holds.places : []),
      context,
    },
  };
}

function collectWiderActions(asked: AskedSettings, facts: SettingFacts, holds: Holdings): string[] {
  // A name that nothing answers to is refused as unknown.
  const choice = pickTaskChoice(asked.actions ?? null, facts);

  if (choice.kind === 'unknown' || choice.actions === null) {
    return [];
  }

  const held = pickGivenChoice(holds, facts.settingTools);

  const toolNames = new Map(facts.tools.map((tool) => [tool.operation, tool.name]));

  // Every task keeps some of them anyway, and one that comes with the skills is refused by its own words.
  const free = [...KEPT_AREAS, ...facts.settingTools.skillReads];

  return choice.actions
    .map((action) => action.name)
    .filter((name) => !isGiven(held, name) && !isCovered(free, name))
    .map((name) => toolNames.get(name) ?? name);
}

function collectWiderAccounts(
  asked: AskedSettings,
  facts: SettingFacts,
  holds: Holdings,
): string[] {
  const held = new Set(holds.accounts.map((account) => `${account.type} ${account.id}`));

  return (asked.accounts ?? []).filter((name) => {
    const picked = pickTaskAccounts([name], facts.accounts, []);

    return (
      picked.kind === 'accounts' &&
      picked.accounts.some((account) => !held.has(`${account.type} ${account.id}`))
    );
  });
}

// The starter's tools and triggers that are there now, less those that a list has to name and those that
// go with a setting or a tool which the new task lacks.
function pickInherited(
  facts: SettingFacts,
  holds: Holdings,
  context: TaskContext,
): readonly string[] {
  const settingTools = facts.settingTools;
  const choice = pickGivenChoice({ ...holds, context, skills: [] }, settingTools);

  return [...facts.tools.map((tool) => tool.operation), ...facts.triggers].filter(
    (name) =>
      isGiven(choice, name) && !isNamedOnly(name) && !settingTools.starterReads.includes(name),
  );
}
