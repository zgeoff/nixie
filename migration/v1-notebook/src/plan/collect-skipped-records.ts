import type { V1NotebookRecord, V1NotebookSource } from '../types';
import { parseRecordPayload } from './parse-record-payload';

// v1 notebook records that no v2 event copies, such as each read of a note, whose last time the note's
// row keeps. Each is checked against the payload v1 writes for its kind; a
// record of another shape stays unexplained and refuses the import.
export function collectSkippedRecords(
  source: V1NotebookSource,
  forgottenIDs: ReadonlySet<string>,
): readonly number[] {
  const noteIDs = new Set(source.notes.map((note) => note.note_id));
  const unretiredIDs = new Set<string>();

  const explained: number[] = [];

  for (const record of source.records) {
    const noteID = parseNoteOnly(record);

    if (noteID === undefined || !noteIDs.has(noteID)) {
      continue;
    }

    if (record.kind === 'notebook.note_read' || record.kind === 'notebook.private_opened') {
      explained.push(record.sequence);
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

  // A retirement that v1 later undid leaves no trace, because the note is current again.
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

  return explained;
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
