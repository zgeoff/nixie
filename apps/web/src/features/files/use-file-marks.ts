import { useQueries } from '@tanstack/react-query';
import { useReadAct } from '../../system/act/use-read-act.ts';
import { buildFileMarksKey } from '../../system/modules/build-file-marks-key.ts';
import type { ListedFile } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';

// The marks of the listed files by file ID, such as "Sent to you". It asks each module that marks
// files once for each page of the list. A module that fails to answer leaves its marks out.
export function useFileMarks(
  pages: readonly (readonly ListedFile[])[],
): ReadonlyMap<string, string> {
  const modules = useWebModules();
  const read = useReadAct();

  const asked = modules.flatMap((module) => {
    const mark = module.markFiles;

    return mark === undefined
      ? []
      : pages
          .filter((files) => files.length > 0)
          .map((files) => ({ name: module.name, mark, files }));
  });

  return useQueries({
    queries: asked.map((one) => ({
      queryKey: [...buildFileMarksKey(one.name), ...one.files.map((file) => file.file)],
      queryFn: () => one.mark(one.files, read),
    })),
    combine: (answers) => new Map(answers.flatMap((answer) => [...(answer.data ?? [])])),
  });
}
