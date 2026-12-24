import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useActors } from '../actors/use-actors.ts';
import { describeCallError } from '../errors/describe-call-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';
import { collectLatestRecords } from './collect-latest-records.ts';

export interface LinkedActionProps {
  readonly actionID: string;
}

// The one action that a link names, already open, above a link to the whole list.
export function LinkedAction(props: LinkedActionProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();

  const activity = useQuery(
    buildOperationQuery(nixie, 'kernel.activity', { actionID: props.actionID, newestFirst: true }),
  );

  const [record] = collectLatestRecords(activity.data?.records ?? []);

  return (
    <>
      {activity.isPending ? <p className={pageStyles.muted}>Loading the action…</p> : null}
      {activity.isError ? (
        <p role="alert">
          The action did not load. {describeCallError(activity.error)}{' '}
          <button
            onClick={() => {
              void activity.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {activity.isSuccess && record === undefined ? (
        <p role="status">nixie has no record of this action.</p>
      ) : null}
      {record === undefined ? null : (
        <ol aria-label="Activity" className={pageStyles.list}>
          <ActionRow actors={actors} isOpenAtFirst key={record.id} record={record} />
        </ol>
      )}
      <Link className={pageStyles.link} search={{}} to="/activity">
        Show everything nixie did
      </Link>
    </>
  );
}
