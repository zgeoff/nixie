import type { V1NotebookRecord, V1NotebookSource } from '../types';
import { parseRecordPayload } from './parse-record-payload';

export interface SkippedRecords {
  // records this release keeps nothing of, each still accounted for
  readonly explained: readonly number[];

  // notebook.note_read and notebook.private_opened records, which only marked a read
  readonly readMarks: number;
}

// v1 notebook records with no v2 event. Their payload is assumed to be exactly { note }, the shape
// the other note records carry; a record of another shape stays unexplained and refuses the import.
export function collectSkippedRecords(
  source: V1NotebookSource,
  forgottenIDs: ReadonlySet<string>,
): SkippedRecords {
  const noteIDs = new Set(source.notes.map((note) => note.note_id));
  const unretiredIDs = new Set<string>();

  const explained: number[] = [];
  let readMarks = 0;

  for (const record of source.records) {
    const noteID = parseNoteOnly(record);

    if (noteID === undefined || !noteIDs.has(noteID)) {
      continue;
    }

    if (record.kind === 'notebook.note_read' || record.kind === 'notebook.private_opened') {
      explained.push(record.sequence);

      readMarks += 1;
    } else if (record.kind === 'notebook.note_unretired') {
      explained.push(record.sequence);
      unretiredIDs.add(noteID);
    } else if (
      (record.kind === 'notebook.note_forgetting' || record.kind === 'notebook.note_forgotten') &&
      forgottenIDs.has(noteID)
    ) {
      explained.push(record.sequence);
    }
  }

  // A retirement v1 later undid leaves no trace in v2, which has no unretire.
  for (const record of source.records) {
    const noteID = parseNoteOnly(record);

    if (
      record.kind === 'notebook.note_retired' &&
      noteID !== undefined &&
      unretiredIDs.has(noteID)
    ) {
      explained.push(record.sequence);
    }
  }

  return { explained, readMarks };
}

function parseNoteOnly(record: V1NotebookRecord): string | undefined {
  const parsed = parseRecordPayload(record);
  const noteID = parsed?.['note'];

  return parsed !== undefined && Object.keys(parsed).length === 1 && typeof noteID === 'string'
    ? noteID
    : undefined;
}
