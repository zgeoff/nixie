import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { toPlaceHash } from './to-place-hash.ts';

export interface OtherTaskLinkProps {
  readonly taskID: string;

  // where in its thread the link opens, or null for the task's page alone
  readonly place: { readonly threadID: string; readonly atMs: number } | null;
}

// The task that sent a message to this one, by its name. A forgotten task has none.
export function OtherTaskLink(props: OtherTaskLinkProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'tasks.list', { include: 'all' }));
  const name = listed.data?.tasks.find((task) => task.taskID === props.taskID)?.name;

  return (
    <Link
      className={pageStyles.link}
      params={{ taskID: props.taskID }}
      to="/tasks/$taskID"
      {...(props.place === null
        ? {}
        : { search: { thread: props.place.threadID }, hash: toPlaceHash(props.place.atMs) })}
    >
      {name ?? 'Another task'}
    </Link>
  );
}
