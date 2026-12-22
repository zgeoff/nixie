import type { SubjectRef } from '../modules/types.ts';
import { useSubjectNameReads } from './use-subject-name-reads.ts';

// The name of each subject, in order, as the page shows it now.
export function useSubjectNames(subjects: readonly SubjectRef[]): readonly string[] {
  return useSubjectNameReads(subjects).map((name) => name.text);
}
