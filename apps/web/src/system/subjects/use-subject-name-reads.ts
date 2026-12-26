import { useQueries } from '@tanstack/react-query';
import { hasFirstTryEnded } from '../act/has-first-try-ended.ts';
import { useReadAct } from '../act/use-read-act.ts';
import type { SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { buildSubjectNameKey } from './build-subject-name-key.ts';
import { formatSubject } from './format-subject.ts';
import { pickSubjectNamer } from './pick-subject-namer.ts';

export interface SubjectName {
  readonly text: string;

  // whether the name has loaded or failed, so it is not still to come and wrap onto another line
  readonly isSettled: boolean;
}

// The name of each subject, in order, from the module that owns its type. A subject no module
// names, or one still loading, shows by its type and ID. Names of one type are read again when
// the owning module's watch fires.
export function useSubjectNameReads(subjects: readonly SubjectRef[]): readonly SubjectName[] {
  const modules = useWebModules();
  const read = useReadAct();
  const namers = subjects.map((subject) => pickSubjectNamer(modules, subject));

  const reads = useQueries({
    queries: subjects.map((subject, index) => {
      const namer = namers[index] ?? null;

      return {
        queryKey: [...buildSubjectNameKey(subject.type), subject.id],
        queryFn: (): Promise<string | null> =>
          namer === null ? Promise.resolve(null) : namer.name(subject, read),
        enabled: namer !== null,
        staleTime: Number.POSITIVE_INFINITY,
      };
    }),
  });

  return subjects.map((subject, index) => {
    const name = reads[index];
    const text = name === undefined || name.isError ? null : name.data;

    return {
      text: text ?? formatSubject(subject),
      isSettled: namers[index] === null || (name !== undefined && hasFirstTryEnded(name)),
    };
  });
}
