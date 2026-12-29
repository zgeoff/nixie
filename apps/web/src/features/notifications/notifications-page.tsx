import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { QuietHoursForm } from './quiet-hours-form.tsx';

export function NotificationsPage(): ReactNode {
  const nixie = useNixieClient();
  const read = useQuery(buildOperationQuery(nixie, 'notifications.read', {}));
  const notifications = read.data;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Notices</h1>
      <p>
        When something waits for you and no client shows nixie, nixie sends this browser a notice
        with its question. Tap it to open the approvals. Due reminders and messages send notices
        too. A locked screen shows the words, unless your device hides them.
      </p>
      <Link className={pageStyles.link} to="/permissions">
        Change device permissions
      </Link>
      {read.isPending ? <p className={pageStyles.muted}>Loading your notices…</p> : null}
      {read.isError ? (
        <p role="alert">
          Your notices did not load. {describeRequestError(read.error)}{' '}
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
        <QuietHoursForm
          key={JSON.stringify(notifications.quietHours)}
          quietHours={notifications.quietHours}
        />
      )}
    </main>
  );
}
