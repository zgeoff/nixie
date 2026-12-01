import type { NotebookRecordKind } from '../record/notebook-record-kind';

type RetireRecordKind = Extract<
  NotebookRecordKind,
  'notebook.note_retired' | 'notebook.note_unretired'
>;

// null when the note is already as asked, so the call appends nothing
export function pickRetireRecordKind(
  retiredAt: number | null,
  isRetired: boolean,
): RetireRecordKind | null {
  if ((retiredAt !== null) === isRetired) {
    return null;
  }

  return isRetired ? 'notebook.note_retired' : 'notebook.note_unretired';
}
