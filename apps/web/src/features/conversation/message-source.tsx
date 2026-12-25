import { useQueries } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useReadAct } from '../../system/act/use-read-act.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildSubjectNameKey } from '../../system/subjects/build-subject-name-key.ts';

export interface MessageSourceProps {
  readonly threadID: string;
  readonly atMs: number;
}

// The page of the thread that a message came from, such as a task's. A module that fails to answer
// leaves its link out.
export function MessageSource(props: MessageSourceProps): ReactNode {
  const threadID = props.threadID;
  const atMs = props.atMs;
  const read = useReadAct();
  const modules = useWebModules().filter((module) => module.describeThread !== undefined);

  // Under the name of the module's own subject, so a new name or a forget reads it again.
  const origins = useQueries({
    queries: modules.map((module) => ({
      queryKey: [
        ...buildSubjectNameKey(module.subjects?.types[0] ?? module.name),
        'thread',
        threadID,
        atMs,
      ],
      queryFn: () => module.describeThread?.({ threadID, atMs }, read) ?? Promise.resolve(null),
      staleTime: Number.POSITIVE_INFINITY,
    })),
    combine: (answers) => answers.flatMap((answer) => answer.data ?? []),
  });

  return origins.map((origin) =>
    origin.to === undefined ? null : (
      <Link className={pageStyles.link} hash={origin.hash ?? ''} key={origin.to} to={origin.to}>
        {origin.label}
      </Link>
    ),
  );
}
