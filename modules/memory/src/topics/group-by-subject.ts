import { MEMORY_SUBJECTS } from '../constants.ts';
import type { MemorySubject } from '../types.ts';

export interface SubjectGroup<Row> {
  readonly subject: MemorySubject;

  // the agent that the notes are about, when that isn't the reader
  readonly about: string | null;
  readonly held: readonly Row[];
}

// The rows under each subject, in the order of the subjects. Notes about each other agent make a
// group of their own, so none reads as a note about the reader.
export function groupBySubject<
  Row extends { readonly subject: MemorySubject; readonly aboutName: string | null },
>(rows: readonly Row[]): readonly SubjectGroup<Row>[] {
  return MEMORY_SUBJECTS.flatMap((subject) => {
    const groups = Map.groupBy(
      rows.filter((row) => row.subject === subject),
      (row) => row.aboutName,
    );

    return [...groups]
      .toSorted(([left], [right]) => (left ?? '').localeCompare(right ?? ''))
      .map(([about, held]) => ({ subject, about, held }));
  });
}
