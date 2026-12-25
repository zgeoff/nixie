import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { RuleItems } from '../change/create-rule-items.ts';
import { pickNoteWriter } from '../change/pick-note-writer.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import type { NoteWriter, RuleBody } from '../types.ts';
import { readNoteVersions } from './read-note-versions.ts';

export interface NoteWriterDeps {
  // your actor's ID, which tells your notes from nixie's
  readonly you: string;
  readonly items: Pick<RuleItems, 'history' | 'read'>;
}

interface NotedRule {
  readonly item: SubjectRef;

  // null for a rule that can't be read
  readonly body: RuleBody | null;
}

// Who wrote the note of each rule as it stands, by the rule's ID, with no entry for a rule without a
// note. Only a rule that both you and nixie wrote versions of needs its earlier versions opened.
export async function readNoteWriters(
  tx: ReadTx<RulesScope>,
  rules: readonly NotedRule[],
  deps: NoteWriterDeps,
): Promise<ReadonlyMap<string, NoteWriter>> {
  const noted = rules.filter((rule) => rule.body?.note !== undefined);

  const writers = new Map<string, NoteWriter>();

  if (noted.length === 0) {
    return writers;
  }

  const rows = await tx.db
    .selectFrom('rules_rule_versions')
    .select(['item_id', 'actor_id'])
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
      rows
        .filter((row) => row.item_id === item.id)
        .map((row): NoteWriter => (row.actor_id === deps.you ? 'you' : 'nixie')),
    );

    const [only, ...others] = sides;

    if (only !== undefined && others.length === 0) {
      writers.set(item.id, only);
    } else {
      const versions = await readNoteVersions(tx, deps.items, item);

      writers.set(item.id, pickNoteWriter(versions, deps.you));
    }
  }

  return writers;
}
