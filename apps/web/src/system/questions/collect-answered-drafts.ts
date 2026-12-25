import type { SchemaDraft } from './collect-edits.ts';

// What an answered card shows in each field you changed, by the field's key: the lines you kept of a
// list, the words you typed, or the words of the field's own form.
export function collectAnsweredDrafts(
  lists: ReadonlyMap<string, string>,
  typed: ReadonlyMap<string, string>,
  forms: ReadonlyMap<string, SchemaDraft>,
): ReadonlyMap<string, string> {
  return new Map([
    ...lists,
    ...typed,
    ...[...forms].map(
      ([key, draft]) =>
        [key, (draft.kind === 'built' ? draft.words : undefined) ?? 'As you changed it'] as const,
    ),
  ]);
}
