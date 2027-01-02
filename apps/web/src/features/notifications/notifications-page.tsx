import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { QuietHoursForm } from './quiet-hours-form.tsx';

export function NotificationsPage(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const query = buildOperationQuery(nixie, 'notifications.read', {});
  const read = useQuery(query);
  const notifications = read.data;

  return (
    <main
      className={css({
        marginInline: 'auto',
        maxWidth: '2xl',
        padding: { base: '4', md: '6' },
        overflowWrap: 'anywhere',
      })}
    >
      <div className={pageStyles.stack}>
        <h1 className={pageStyles.heading}>Notices</h1>
        <div className={pageStyles.rowHeader}>
          <h2 className={pageStyles.subheading}>This browser</h2>
          <Link className={pageStyles.sectionLink} to="/permissions">
            Change device permissions
          </Link>
        </div>
        <p>
          With Notifications on, you can get messages and calls even while nixie is open. When you
          close or hide nixie on every device, you’ll also get questions that need your approval.
          Tap a question to open Approvals.
        </p>
        <p className={pageStyles.muted}>
          Anyone who can see your lock screen may see the text. Hide notification previews in your
          device settings to keep it private.
        </p>
        <Ground />
        {read.isPending ? (
          <p role="status" className={pageStyles.muted}>
            Loading your notices…
          </p>
        ) : null}
        {read.isError ? (
          <p role="alert">
            Your notices did not load. {describeRequestError(read.error)}{' '}
            <Pressable
              kind="plain"
              size="medium"
              label="Load them again"
              onClick={() => {
                void read.refetch();
              }}
            />
          </p>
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
      </div>
    </main>
  );
}
