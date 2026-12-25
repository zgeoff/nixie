import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import type { LinksTable, NotebookScope } from '../types.ts';

type Tx = ReadTx<NotebookScope>;

// The links of every note, oldest first.
export function readLinks(tx: Tx): Promise<LinksTable[]> {
  return selectLinks(tx).execute();
}

export function readLinksFrom(tx: Tx, noteID: string): Promise<LinksTable[]> {
  return selectLinks(tx).where('from_id', '=', noteID).execute();
}

export function readLinksAt(tx: Tx, subject: SubjectRef): Promise<LinksTable[]> {
  return selectLinks(tx)
    .where('to_type', '=', subject.type)
    .where('to_id', '=', subject.id)
    .execute();
}

function selectLinks(tx: Tx) {
  return tx.db.selectFrom('notebook_links').selectAll().orderBy('at_ms').orderBy('event_id');
}
