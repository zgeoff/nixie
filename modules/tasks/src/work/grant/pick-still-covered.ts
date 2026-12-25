import { isCovered } from '../choice/is-covered.ts';
import { isNamedOnly } from '../choice/is-named-only.ts';
import type { WholeDefinition } from '../state/stored-definition.ts';
import type { TaskAction, TaskRules } from '../types.ts';

// What is left of what the user's rules covered, once a task has only what it has now. The rules for a
// tool or a place go when the task loses it, so one that it gets back is new again.
export function pickStillCovered(
  covered: WholeDefinition,
  now: WholeDefinition,
  collectWiderPlaces: TaskRules['collectWiderPlaces'],
): WholeDefinition {
  return {
    ...covered,
    actions: pickSharedActions(covered.actions, now.actions),
    places: [
      ...new Set([
        ...pickInside(covered.places, now.places, collectWiderPlaces),
        ...pickInside(now.places, covered.places, collectWiderPlaces),
      ]),
    ],
    context: { ...covered.context, memory: covered.context.memory && now.context.memory },
    skills: now.skills.length === 0 ? [] : covered.skills,
  };
}

// null stands for everything but what a list has to name, so the other list is all that both hold.
function pickSharedActions(
  first: readonly TaskAction[] | null,
  second: readonly TaskAction[] | null,
): WholeDefinition['actions'] {
  if (first === null || second === null) {
    const listed = first ?? second;

    return listed?.filter((action) => !isNamedOnly(action.name)) ?? null;
  }

  const shared = [...pickNamedIn(first, second), ...pickNamedIn(second, first)];

  return [...new Map(shared.map((action) => [action.name, action])).values()];
}

// The actions of one list that the other names, by their own name or by their area.
function pickNamedIn(list: readonly TaskAction[], other: readonly TaskAction[]): TaskAction[] {
  const names = other.map((action) => action.name);

  return list.filter((action) => isCovered(names, action.name));
}

function pickInside(
  places: readonly string[],
  others: readonly string[],
  collectWiderPlaces: TaskRules['collectWiderPlaces'],
): string[] {
  const wider = new Set(collectWiderPlaces(places, others));

  return places.filter((place) => !wider.has(place));
}
