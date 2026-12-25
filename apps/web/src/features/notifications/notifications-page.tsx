import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { BrowserControl } from './browser-control.tsx';
import { QuietHoursForm } from './quiet-hours-form.tsx';
import type { BrowserPush } from './types.ts';
import { WaitingList } from './waiting-list.tsx';
import { WaitsForm } from './waits-form.tsx';

export interface NotificationsPageProps {
  readonly push: BrowserPush;
}

// Where the user turns notifications on for this browser, and says when none may come.
export function NotificationsPage(props: NotificationsPageProps): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'notifications.read', {}));
  const notifications = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Notifications</h1>
      <p>
        When something waits for you and you aren't looking at nixie, nixie tells this browser how
        many things wait, and never what they are. A browser that locks itself shows no number. Tap
        the notification to open the page where they wait.
      </p>
      {read.isPending ? <p className={pageStyles.muted}>Loading your notifications…</p> : null}
      {read.isError ? (
        <p role="alert">
          Your notifications did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {notifications === undefined ? null : (
        <>
          <BrowserControl publicKey={notifications.publicKey} push={props.push} />
          <WaitingList waiting={notifications.waiting} />
          <QuietHoursForm
            key={JSON.stringify(notifications.settings.quietHours)}
            quietHours={notifications.settings.quietHours}
          />
          <WaitsForm
            key={`${String(notifications.settings.batchSeconds)} ${String(notifications.settings.presenceSeconds)}`}
            settings={notifications.settings}
          />
        </>
      )}
    </main>
  );
}
