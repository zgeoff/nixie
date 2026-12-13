import type { LinkedNote } from '@heynixie/memory';
import type { NoteIndex } from '../index/start-note-index';
import type { NotebookContext, NotebookTables } from '../types';

export async function readNotesLinkingItem(
  context: NotebookContext,
  index: NoteIndex,
  itemID: string,
  limit: number,
): Promise<readonly LinkedNote[]> {
  const rows = await context.log.writer.db
    .$extendTables<NotebookTables>()
    .selectFrom('notebook_links')
    .innerJoin('notebook_notes', 'notebook_notes.note_id', 'notebook_links.from_note_id')
    .select([
      'notebook_links.from_note_id',
      'notebook_links.type',
      'notebook_links.from_item',
      'notebook_notes.short_id',
    ])
    .where('notebook_links.target_kind', '=', 'memory')
    .where('notebook_links.target_id', '=', itemID)
    .where('notebook_notes.state', '=', 'active')
    .orderBy('notebook_links.created_at')
    .orderBy('notebook_notes.short_id')
    .orderBy('notebook_links.from_item')
    .orderBy('notebook_links.type')
    .limit(limit)
    .execute();

  return rows.flatMap((row) => {
    const meta = index.findMeta(row.from_note_id);

    return meta === undefined
      ? []
      : [
          {
            note: row.short_id,
            title: meta.title,
            type: row.type,
            ...(row.from_item === 0 ? {} : { item: row.from_item }),
          },
        ];
  });
}
