import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { RuleItems } from '../change/create-rule-items.ts';
import type { NoteVersion } from '../change/pick-note-writer.ts';
import type { RulesScope } from '../schema/rules-tables.ts';
import { parseVersionWriter } from './parse-version-writer.ts';

export interface NoteWriterDeps {
  // your actor's ID, which tells your notes from nixie's
  readonly you: string;
  readonly items: Pick<RuleItems, 'isShippedNote' | 'read'>;
}

// Every version of a rule with who wrote the note it brought in, oldest first.
export async function readNoteVersions(
  tx: ReadTx<RulesScope>,
  item: SubjectRef,
  deps: NoteWriterDeps,
): Promise<readonly NoteVersion[]> {
  const rows = await tx.db
    .selectFrom('rules_rule_versions')
    .select(['version', 'actor_id', 'clear_json'])
    .where('item_id', '=', item.id)
    .orderBy('version')
    .execute();

  const versions: NoteVersion[] = [];

  for (const row of rows) {
    const read = await deps.items.read(tx, item, row.version);

    versions.push({
      writer: parseVersionWriter(row, deps.you),
      body: read.kind === 'found' ? read.item.body : null,
    });
  }

  return versions;
}
