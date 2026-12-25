import { useQueries } from '@tanstack/react-query';
import { useReadAct } from '../../system/act/use-read-act.ts';
import type { FileOrigin, ListedFile } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';

// What each module can say of the file. A module that fails to answer leaves its part out.
export function useFileOrigins(file: ListedFile): readonly FileOrigin[] {
  const modules = useWebModules();
  const read = useReadAct();

  return useQueries({
    queries: modules.map((module) => ({
      queryKey: ['file-origin', module.name, file.file],
      queryFn: () => module.describeFile?.(file, read) ?? Promise.resolve(null),
    })),
    combine: (answers) => answers.flatMap((answer) => answer.data ?? []),
  });
}
