import { isNamedOnly } from '../choice/is-named-only.ts';
import { pickTaskAccounts } from '../choice/pick-task-accounts.ts';
import { pickTaskChoice } from '../choice/pick-task-choice.ts';
import type { AskedSettings, SettingFacts } from '../definition/types.ts';
import type { TaskRules } from '../types.ts';
import type { Holdings } from './pick-held-by-both.ts';

export interface WiderRefusal {
  readonly kind: 'wider-than-starter';
  readonly actions: string[];
  readonly places: string[];
  readonly skills: string[];
  readonly accounts: string[];
}

export type StartedAsked =
  | { readonly kind: 'asked'; readonly asked: AskedSettings }
  | { readonly kind: 'refused'; readonly refusal: WiderRefusal };

interface Started {
  readonly asked: AskedSettings;
  readonly facts: SettingFacts;
  readonly isOngoing: boolean;
}

// What a task that another one starts is given: what the call names, as far as the starter holds it, and
// what the starter holds for each part that the call leaves out. A list of tools that an ongoing one
// leaves out stays out, so it is refused as any task that goes on.
export function pickStartedAsked(
  started: Started,
  holds: Holdings,
  collectWiderPlaces: TaskRules['collectWiderPlaces'],
): StartedAsked {
  const asked = started.asked;
  const facts = started.facts;

  const wider: WiderRefusal = {
    kind: 'wider-than-starter',
    actions: collectWiderActions(asked, facts, holds),
    places: [...collectWiderPlaces(asked.places ?? [], holds.places)],
    skills: (asked.skills ?? []).filter((skill) => holds.skills?.includes(skill) === false),
    accounts: collectWiderAccounts(asked, facts, holds),
  };

  const count =
    wider.actions.length + wider.places.length + wider.skills.length + wider.accounts.length;

  if (count > 0) {
    return { kind: 'refused', refusal: wider };
  }

  const actions = asked.actions ?? (started.isOngoing ? undefined : pickInherited(facts, holds));

  return {
    kind: 'asked',
    asked: {
      ...asked,
      actions,
      places: asked.places ?? (asked.actions === undefined ? holds.places : []),
      skills: asked.skills ?? holds.skills,
      accounts: asked.accounts,
      context: {
        persona: holds.context.persona && asked.context?.persona !== false,
        memory: holds.context.memory && asked.context?.memory !== false,
      },
    },
  };
}

function collectWiderActions(asked: AskedSettings, facts: SettingFacts, holds: Holdings): string[] {
  // A name that nothing answers to is refused as unknown.
  const choice = pickTaskChoice(asked.actions ?? null, facts);

  if (choice.kind === 'unknown' || choice.actions === null || holds.actions === null) {
    return [];
  }

  const held = new Set(holds.actions.map((action) => action.name));
  const toolNames = new Map(facts.tools.map((tool) => [tool.operation, tool.name]));

  return choice.actions
    .map((action) => action.name)
    .filter((name) => !held.has(name))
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

// The starter's tools and triggers that are there now, less those that a list has to name.
function pickInherited(facts: SettingFacts, holds: Holdings): readonly string[] {
  const known = new Set([...facts.tools.map((tool) => tool.operation), ...facts.triggers]);

  const names = holds.actions?.map((action) => action.name) ?? [...known];

  return names.filter((name) => known.has(name) && !isNamedOnly(name));
}
