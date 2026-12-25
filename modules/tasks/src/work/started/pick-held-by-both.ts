import type { WholeDefinition } from '../state/stored-definition.ts';
import type { TaskRules } from '../types.ts';

// What a task may use, as far as what it gives another goes.
export type Holdings = Pick<
  WholeDefinition,
  'actions' | 'places' | 'skills' | 'accounts' | 'context'
>;

// What a task that works holds: what its run began with and what the task still has. So it gives away
// neither what it lost since nor what it only gets at its next start.
export function pickHeldByBoth(
  began: Holdings,
  now: Holdings,
  collectWiderPlaces: TaskRules['collectWiderPlaces'],
): Holdings {
  const widerPlaces = new Set(collectWiderPlaces(began.places, now.places));

  // null stands for everything, so the other list is all that both hold.
  const actions =
    began.actions === null || now.actions === null
      ? (began.actions ?? now.actions)
      : pickBoth(began.actions, now.actions, (action) => action.name);

  return {
    actions,
    places: began.places.filter((place) => !widerPlaces.has(place)),
    skills: pickBoth(began.skills, now.skills, (skill) => skill),
    accounts: pickBoth(began.accounts, now.accounts, (account) => `${account.type} ${account.id}`),
    context: {
      persona: began.context.persona && now.context.persona,
      memory: began.context.memory && now.context.memory,
    },
  };
}

function pickBoth<Entry>(
  first: readonly Entry[],
  second: readonly Entry[],
  toKey: (entry: Entry) => string,
): Entry[] {
  const kept = new Set(second.map((entry) => toKey(entry)));

  return first.filter((entry) => kept.has(toKey(entry)));
}
