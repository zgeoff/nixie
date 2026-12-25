import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { pickNoteWriter } from '../change/pick-note-writer.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { NoteWriter, RuleBody } from '../types.ts';
import { parseVersionWriter } from './parse-version-writer.ts';
import { readNoteVersions } from './read-note-versions.ts';
import type { NoteWriterDeps } from './read-note-versions.ts';

interface NotedRule {
  readonly item: SubjectRef;

  // null for a rule that can't be read
  readonly body: RuleBody | null;
}

// Who wrote the note of each rule as it stands, by the rule's ID, with no entry for a rule without a
// note. A note that the app shipped is nixie's, whoever holds the rule. Only a rule whose versions
// you and nixie both wrote needs its earlier versions opened.
export async function readNoteWriters(
  tx: ReadTx<RulesScope>,
  rules: readonly NotedRule[],
  deps: NoteWriterDeps,
): Promise<ReadonlyMap<string, NoteWriter>> {
  const noted = rules.flatMap((rule) =>
    rule.body?.note === undefined ? [] : [{ item: rule.item, note: rule.body.note }],
  );

  const writers = new Map<string, NoteWriter>();

  if (noted.length === 0) {
    return writers;
  }

  const rows = await tx.db
    .selectFrom('rules_rule_versions')
    .select(['item_id', 'actor_id', 'clear_json'])
    .distinct()
    .where(
      'item_id',
      'in',
      noted.map((rule) => rule.item.id),
    )
    .execute();

  for (const rule of noted) {
    const item = rule.item;

    const sides = new Set(
      rows.filter((row) => row.item_id === item.id).map((row) => parseVersionWriter(row, deps.you)),
    );

    const [only, ...others] = sides;

    if (deps.items.isShippedNote(rule.note)) {
      writers.set(item.id, 'nixie');
    } else if (only !== undefined && others.length === 0) {
      writers.set(item.id, only);
    } else {
      const versions = await readNoteVersions(tx, item, deps);

      writers.set(item.id, pickNoteWriter(versions));
    }
  }

  return writers;
}
