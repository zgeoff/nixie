import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { QuietHoursForm } from './quiet-hours-form.tsx';

export function NotificationsPage(): ReactNode {
  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Notices</h1>
      <QuietHours />
    </main>
  );
}

export function QuietHours(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const query = buildOperationQuery(nixie, 'notifications.read', {});
  const read = useQuery(query);
  const notifications = read.data;

  return (
    <div className={pageStyles.stack}>
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading your notices…
        </p>
      ) : null}
      {read.isError ? (
        <div className={pageStyles.stack}>
          <p role="alert">Your notices did not load. {describeRequestError(read.error)}</p>
          <div>
            <Pressable
              kind="plain"
              size="medium"
              label="Load them again"
              onClick={() => {
                void read.refetch();
              }}
            />
          </div>
        </div>
      ) : null}
      {notifications === undefined ? null : (
        <QuietHoursForm
          key={JSON.stringify(notifications.quietHours)}
          quietHours={notifications.quietHours}
          onSaved={(quietHours) => {
            queryClient.setQueryData(query.queryKey, (current) =>
              current === undefined ? current : { ...current, quietHours },
            );
          }}
        />
      )}
      <div>
        <Link className={pageStyles.sectionLink} to="/permissions">
          Change device permissions
        </Link>
      </div>
    </div>
  );
}
