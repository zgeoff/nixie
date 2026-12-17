import { useQueries, useQueryClient } from '@tanstack/react-query';
import { buildActQuery } from '../act/build-act-query.ts';
import type { ReadAct, SubjectRef } from '../modules/types.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { buildSubjectNameKey } from './build-subject-name-key.ts';
import { formatSubject } from './format-subject.ts';
import { pickSubjectNamer } from './pick-subject-namer.ts';

// The name of each subject, in order, from the module that owns its type. A subject no module
// names, or one still loading, shows by its type and ID. Names of one type are read again when
// the owning module's watch fires.
export function useSubjectNames(subjects: readonly SubjectRef[]): readonly string[] {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const queryClient = useQueryClient();

  const read: ReadAct = (name, input) =>
    queryClient.query({
      ...buildActQuery(nixie, name, input),
      staleTime: Number.POSITIVE_INFINITY,
    });

  const names = useQueries({
    queries: subjects.map((subject) => {
      const namer = pickSubjectNamer(modules, subject);

      return {
        queryKey: [...buildSubjectNameKey(subject.type), subject.id],
        queryFn: (): Promise<string | null> =>
          namer === null ? Promise.resolve(null) : namer.name(subject, read),
        enabled: namer !== null,
        staleTime: Number.POSITIVE_INFINITY,
      };
    }),
  });

  return subjects.map((subject, index) => names[index]?.data ?? formatSubject(subject));
}
