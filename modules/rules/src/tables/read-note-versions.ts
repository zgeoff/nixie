import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { RuleItems } from '../change/create-rule-items.ts';
import type { NoteVersion } from '../change/pick-note-writer.ts';
import type { RulesScope } from '../schema/rules-tables.ts';

// Every version of a rule with who made it, oldest first, as the choice of its note's writer reads it.
export async function readNoteVersions(
  tx: ReadTx<RulesScope>,
  items: Pick<RuleItems, 'history' | 'read'>,
  item: SubjectRef,
): Promise<readonly NoteVersion[]> {
  const versions: NoteVersion[] = [];

  for (const head of await items.history(tx, item)) {
    const read = await items.read(tx, item, head.version);

    versions.push({ actorID: head.actorID, body: read.kind === 'found' ? read.item.body : null });
  }

  return versions;
}
