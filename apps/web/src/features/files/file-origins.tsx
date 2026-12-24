import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useReadAct } from '../../system/act/use-read-act.ts';
import type { ListedFile } from '../../system/modules/types.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface FileOriginsProps {
  readonly file: ListedFile;
}

// Where the file came from, with a line from each module that can say. A module that fails to answer
// leaves its line out.
export function FileOrigins(props: FileOriginsProps): ReactNode {
  const modules = useWebModules();
  const read = useReadAct();

  const origins = useQueries({
    queries: modules.map((module) => ({
      queryKey: ['file-origin', module.name, props.file.file],
      queryFn: () => module.describeFile?.(props.file, read) ?? Promise.resolve(null),
    })),
    combine: (answers) => answers.flatMap((answer) => answer.data ?? []),
  });

  return origins.length === 0 ? null : (
    <span className={pageStyles.muted}>
      {origins.map((origin, index) => (
        <span key={origin.label}>
          {index === 0 ? null : ' · '}
          {origin.to === undefined ? (
            origin.label
          ) : (
            <Link className={pageStyles.link} to={origin.to}>
              {origin.label}
            </Link>
          )}
        </span>
      ))}
    </span>
  );
}
