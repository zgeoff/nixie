import type { TaskLimits } from '../../types.ts';
import { pickActionNames } from '../choice/pick-action-names.ts';
import { pickStandingUses } from '../choice/pick-standing-uses.ts';
import type { TaskDefinition } from '../state/stored-definition.ts';
import type { ChangedField } from './types.ts';

export interface GivenFacts {
  // The limits that a run takes, by what a definition asks and the user's default and most.
  readonly toLimits: (definition: TaskDefinition) => TaskLimits;
  readonly collectWiderPlaces: (
    asked: readonly string[],
    had: readonly string[],
  ) => readonly string[];
}

const FIELDS = [
  'actions',
  'places',
  'turns',
  'dollars',
  'uses',
  'skills',
  'accounts',
] as const satisfies readonly ChangedField[];

// The parts of a change that give a task more than it had, which an earlier yes says nothing of: another
// tool, place, account or skill, and a higher limit or cap, or none where there was one.
export function collectGivenMore(
  before: TaskDefinition,
  after: TaskDefinition,
  facts: GivenFacts,
): readonly ChangedField[] {
  const earlier = facts.toLimits(before);
  const later = facts.toLimits(after);

  // A cap on a tool that goes with the change frees nothing.
  const caps = pickStandingUses(before.limits.uses, pickActionNames(after));

  const isFreed = before.onlyUses.some(
    (limit) =>
      !after.onlyUses.some(
        (kept) => kept.type === limit.type && kept.in.every((id) => limit.in.includes(id)),
      ),
  );

  const isMore: Partial<Record<ChangedField, boolean>> = {
    actions: hasMoreNames(pickActionNames(before), pickActionNames(after)),
    places: facts.collectWiderPlaces(after.places, before.places).length > 0,
    turns: isHigher(earlier.turns, later.turns),
    dollars: isHigher(earlier.dollars, later.dollars),
    uses: Object.entries(caps).some(([operation, most]) =>
      isHigher(most, after.limits.uses[operation] ?? null),
    ),
    skills: hasMoreNames(before.skills, after.skills),
    accounts: isFreed || hasMoreNames(toAccountKeys(before), toAccountKeys(after)),
  };

  return FIELDS.filter((field) => isMore[field] === true);
}

// null is every name.
function hasMoreNames(had: readonly string[] | null, has: readonly string[] | null): boolean {
  return had !== null && (has === null || has.some((name) => !had.includes(name)));
}

// null is no limit.
function isHigher(had: number | null, has: number | null): boolean {
  return had !== null && (has === null || has > had);
}

function toAccountKeys(definition: TaskDefinition): readonly string[] {
  return definition.accounts.map((account) => `${account.type} ${account.id}`);
}
