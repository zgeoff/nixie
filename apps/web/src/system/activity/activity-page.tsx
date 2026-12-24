import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { ActivityList } from './activity-list.tsx';
import { LinkedAction } from './linked-action.tsx';

export interface ActivityPageProps {
  // the one action to show, or null for the whole list
  readonly actionID: string | null;
}

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: '4',
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });

// What nixie did, with the rule behind each decision: the client shows it with no model in between.
export function ActivityPage(props: ActivityPageProps): ReactNode {
  return (
    <main className={page}>
      <h1 className={heading}>Activity</h1>
      {props.actionID === null ? (
        <ActivityList />
      ) : (
        <LinkedAction actionID={props.actionID} key={props.actionID} />
      )}
    </main>
  );
}
