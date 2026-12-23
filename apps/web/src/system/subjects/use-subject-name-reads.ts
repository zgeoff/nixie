import { CancelledError, useQueries, useQueryClient } from '@tanstack/react-query';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { hasFirstTryEnded } from '../act/has-first-try-ended.ts';
import type { ReadAct, SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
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
  const nixie = useNixieClient();
  const modules = useWebModules();
  const queryClient = useQueryClient();

  // The name's own query tries again. A retry in here would hide its first failure. A live event
  // cancels a first read to start it over, which is no failure, so the name reads again at once.
  const read: ReadAct = async (name, input) => {
    try {
      return await queryClient.query({
        ...buildOperationQuery(nixie, name, input),
        retry: false,
        staleTime: Number.POSITIVE_INFINITY,
      });
    } catch (error) {
      if (error instanceof CancelledError) {
        return read(name, input);
      }

      throw error;
    }
  };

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

    return {
      text: name?.data ?? formatSubject(subject),
      isSettled: namers[index] === null || (name !== undefined && hasFirstTryEnded(name)),
    };
  });
}
