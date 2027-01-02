import { Inline, Loading, Page, PageHeader, Section } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { QuietHoursForm } from './quiet-hours-form.tsx';

export function NotificationsPage(): ReactNode {
  return (
    <Page width="narrow">
      <PageHeader title="Notices" />
      <QuietHours />
    </Page>
  );
}

export function QuietHours(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const query = buildOperationQuery(nixie, 'notifications.read', {});
  const read = useQuery(query);
  const notifications = read.data;

  return (
    <Section
      detail={
        <svg aria-hidden="true" width="22" height="22" viewBox="0 0 28 28">
          <path
            d="M21 21A12 12 0 0 1 8 4a12 12 0 1 0 15 17z"
            className={css({ fill: 'bright.yellow' })}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </svg>
      }
      title="Quiet hours"
    >
      {read.isPending ? <Loading>Loading your quiet hours…</Loading> : null}
      <ReadProblem read={read}>Your quiet hours did not load.</ReadProblem>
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
      <Inline>
        <PressLink
          arrow
          kind="plain"
          label="Change device permissions"
          size="small"
          to="/permissions"
        />
      </Inline>
    </Section>
  );
}
