import type { MemorySubject } from '@heynixie/memory';
import type { V1MemoryRecord } from '../types.ts';

interface SubjectMark {
  readonly sequence: number;
  readonly subject: MemorySubject;
}

// Each item's subject moves, in order, from v1's marks: a self or shared note, a subject change,
// and a label record that names a subject. An item with none stays the owner's.
export function collectSubjectMarks(
  records: readonly V1MemoryRecord[],
): ReadonlyMap<string, readonly SubjectMark[]> {
  const marks = new Map<string, SubjectMark[]>();

  for (const record of records.toSorted((left, right) => left.sequence - right.sequence)) {
    const mark = pickMark(record);

    if (mark !== null) {
      marks.set(mark.itemID, [
        ...(marks.get(mark.itemID) ?? []),
        { sequence: record.sequence, subject: mark.subject },
      ]);
    }
  }

  return marks;
}

const notedSubjects = new Map<string, MemorySubject>([
  ['memory.self_noted', 'self'],
  ['memory.shared_noted', 'shared'],
]);

function pickMark(
  record: V1MemoryRecord,
): { readonly itemID: string; readonly subject: MemorySubject } | null {
  const noted = notedSubjects.get(record.kind);

  const isSubjectRecord =
    noted !== undefined ||
    record.kind === 'memory.subject_changed' ||
    record.kind === 'memory.labelled';

  if (!isSubjectRecord) {
    return null;
  }

  const payload: unknown = JSON.parse(record.payload);

  if (
    typeof payload !== 'object' ||
    payload === null ||
    !('itemID' in payload) ||
    typeof payload.itemID !== 'string'
  ) {
    throw new Error(`v1 record ${String(record.sequence)} names no item`);
  }

  if (noted !== undefined) {
    return { itemID: payload.itemID, subject: noted };
  }

  const subject = 'subject' in payload ? payload.subject : undefined;

  if (subject === undefined && record.kind === 'memory.labelled') {
    return null;
  }

  if (subject !== 'owner' && subject !== 'shared' && subject !== 'self') {
    throw new Error(`v1 record ${String(record.sequence)} names no known subject`);
  }

  return { itemID: payload.itemID, subject };
}
