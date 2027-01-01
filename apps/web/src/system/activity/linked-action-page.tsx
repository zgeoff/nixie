import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../act/build-operation-query.ts';
import { useActors } from '../actors/use-actors.ts';
import { BackLink } from '../design/back-link/back-link.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';

export interface LinkedActionPageProps {
  readonly actionID: string;
}

const list = css({ fontSize: 'sm' });

// The one action that a link names, already open, above a link to the whole list.
export function LinkedActionPage(props: LinkedActionPageProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();

  const activity = useQuery(
    buildOperationQuery(nixie, 'kernel.activity', { actionID: props.actionID }),
  );

  const record = activity.data?.records[0];

  return (
    <main className={pageStyles.page}>
      <BackLink to="/activity" label="Show everything nixie did" />
      <h1 className={pageStyles.heading}>Activity</h1>
      {activity.isPending ? <p className={pageStyles.muted}>Loading the action…</p> : null}
      {activity.isError ? (
        <p role="alert">
          The action did not load. {describeRequestError(activity.error)}{' '}
          <button
            className={pageStyles.button}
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
        <ol aria-label="Activity" className={list}>
          <ActionRow actors={actors} isOpenAtFirst key={record.id} record={record} />
        </ol>
      )}
    </main>
  );
}
