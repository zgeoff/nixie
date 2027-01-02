import { useQueries } from '@tanstack/react-query';
import { useReadAct } from '../../system/act/use-read-act.ts';
import type { ListedFile, Origin } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { buildSubjectNameKey } from '../../system/subjects/build-subject-name-key.ts';

// What each module can say of the file. A module that fails to answer leaves its part out.
export interface FileOrigin extends Origin {
  readonly area?: string | undefined;
}

export function useFileOrigins(file: ListedFile): readonly FileOrigin[] {
  const modules = useWebModules();
  const read = useReadAct();
  const sources = modules.filter((module) => module.describeFile !== undefined);

  return useQueries({
    queries: sources.map((module) => ({
      queryKey: [
        ...buildSubjectNameKey(module.subjects?.types[0] ?? module.name),
        'file',
        module.name,
        file.file,
      ],
      queryFn: () => module.describeFile?.(file, read) ?? Promise.resolve(null),
    })),
    combine: (answers) =>
      answers.flatMap((answer, index) =>
        answer.data === null || answer.data === undefined || answer.isError
          ? []
          : [{ ...answer.data, area: sources[index]?.area }],
      ),
  });
}
