import type { V1NotebookRecord, V1NotebookSource } from '../types';
import { parseRecordPayload } from './parse-record-payload';

export interface SkippedRecords {
  // records this release keeps nothing of, each still accounted for
  readonly explained: readonly number[];

  // notebook.note_read and notebook.private_opened records, which only marked a read
  readonly readMarks: number;
}

// v1 notebook records with no v2 event, each checked against the payload v1 writes for its kind; a
// record of another shape stays unexplained and refuses the import.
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

// v1's payload for each kind it writes about one note, with the fields beside the note ID. by is
// left out on records v1 wrote before it recorded who forgot.
const NOTE_RECORD_FIELDS: ReadonlyMap<
  string,
  Readonly<Record<string, (value: unknown) => boolean>>
> = new Map([
  ['notebook.note_read', {}],
  ['notebook.private_opened', {}],
  ['notebook.note_retired', {}],
  ['notebook.note_unretired', {}],
  ['notebook.note_forgetting', { version: isPositiveInteger, by: isForgetter }],
  ['notebook.note_forgotten', { shortID: isString, by: isForgetter }],
]);

function parseNoteOnly(record: V1NotebookRecord): string | undefined {
  const parsed = parseRecordPayload(record);
  const fields = NOTE_RECORD_FIELDS.get(record.kind);
  const noteID = parsed?.['note'];

  if (parsed === undefined || fields === undefined || typeof noteID !== 'string') {
    return undefined;
  }

  const isShaped = Object.entries(parsed).every(
    ([key, value]) => key === 'note' || fields[key]?.(value) === true,
  );

  const isComplete = Object.keys(fields).every((key) => key === 'by' || key in parsed);

  return isShaped && isComplete ? noteID : undefined;
}

function isPositiveInteger(value: unknown): boolean {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function isForgetter(value: unknown): boolean {
  return value === 'user' || value === 'assistant';
}

function isString(value: unknown): boolean {
  return typeof value === 'string';
}
