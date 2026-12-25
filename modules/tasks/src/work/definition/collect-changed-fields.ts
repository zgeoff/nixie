import type { TaskDefinition } from '../state/stored-definition.ts';
import type { ChangedField } from './types.ts';

const FIELDS = [
  'actions',
  'places',
  'persona',
  'memory',
  'turns',
  'dollars',
  'uses',
  'report',
  'model',
  'skills',
  'accounts',
  'ownNotes',
] as const satisfies readonly ChangedField[];

// Which parts of what a task was given differ, its trigger apart, whatever order each list is in.
export function collectChangedFields(
  before: TaskDefinition,
  after: TaskDefinition,
): ChangedField[] {
  const earlier = toFieldTexts(before);
  const later = toFieldTexts(after);

  return FIELDS.filter((field) => earlier[field] !== later[field]);
}

function toFieldTexts(
  definition: TaskDefinition,
): Readonly<Record<(typeof FIELDS)[number], string>> {
  return {
    actions: toSortedText(definition.actions?.map((action) => action.name)),
    places: toSortedText(definition.places),
    persona: String(definition.context.persona),
    memory: String(definition.context.memory),
    turns: String(definition.limits.turns),
    dollars: String(definition.limits.dollars),
    uses: toSortedText(
      Object.entries(definition.limits.uses).map(([operation, most]) => `${operation} ${most}`),
    ),
    report: definition.report,
    model: JSON.stringify(definition.model),
    skills: toSortedText(definition.skills ?? undefined),
    accounts: toSortedText(definition.accounts.map((account) => `${account.type} ${account.id}`)),
    ownNotes: String(definition.ownNotes),
  };
}

function toSortedText(entries: readonly string[] | undefined): string {
  return JSON.stringify(entries?.toSorted() ?? null);
}
