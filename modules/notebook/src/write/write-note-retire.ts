import { withWriteTransaction, writeRecordsInTransaction } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import type { NoteRefusal } from '../note/note-refusal';
import { readActiveNoteRow } from '../note/read-note-row';
import { readNoteText } from '../note/read-note-text';
import { noteRetiredCodec } from '../record/note-retired-codec';
import { noteUnretiredCodec } from '../record/note-unretired-codec';
import type { NotebookContext } from '../types';
import { pickRetireRecordKind } from './pick-retire-record-kind';
import { buildUnknownNote } from './write-note-link';

export interface RetireRequest {
  // a short ID: the model drives the only caller, so a UUID reads as unknown
  readonly note: string;
  readonly isRetired: boolean;
}

export type NoteRetire =
  | {
      readonly status: 'set';
      readonly noteID: string;
      readonly shortID: string;
      readonly title: string;
      readonly retiredAt: number | null;
    }
  | { readonly status: 'refused'; readonly refusal: NoteRefusal };

// The check and the record commit in one write transaction, so 2 retires at once append one record.
export function writeNoteRetire(
  context: NotebookContext,
  request: RetireRequest,
): Promise<NoteRetire> {
  return withWriteTransaction(context.log.writer, async (tx): Promise<NoteRetire> => {
    const row = await readActiveNoteRow(tx, request.note);

    if (row === null || row.short_id !== request.note) {
      return buildUnknownNote(request.note);
    }

    // read in the transaction, so the title is the one of the version the row points at
    const text = await readNoteText(
      { deploymentKey: context.log.deploymentKey, writer: { ...context.log.writer, db: tx } },
      row.text_seq,
    );

    if (text === null) {
      return buildUnknownNote(request.note);
    }

    const kind = pickRetireRecordKind(row.retired_at, request.isRetired);

    const set = {
      status: 'set' as const,
      noteID: row.note_id,
      shortID: row.short_id,
      title: text.title,
    };

    if (kind === null) {
      return { ...set, retiredAt: row.retired_at };
    }

    const codec = kind === noteRetiredCodec.kind ? noteRetiredCodec : noteUnretiredCodec;

    const [record] = await writeRecordsInTransaction(tx, context.log, [
      {
        kind: codec.kind,
        definitions: context.definitions(),
        payload: codec.encode({ note: row.note_id }),
      },
    ]);

    invariant(record, 'the log wrote no record for the retire');

    return { ...set, retiredAt: request.isRetired ? record.recordedAt.getTime() : null };
  });
}
