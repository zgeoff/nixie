import { Disclosure, Empty, Inline, List, Row, Stack } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { PressLink } from '../../../system/links/press-link.ts';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { SCHEDULED_THREADS_PATH } from './constants.ts';

export function UpcomingThreads(): ReactNode {
  const query = useQuery(buildOperationQuery(useNixieClient(), 'conversation.list-schedules', {}));
  const items = query.data?.items ?? [];

  const upcoming = items
    .filter((item) => item.state === 'scheduled' && item.nextAtMs !== null)
    .toSorted((left, right) => (left.nextAtMs ?? 0) - (right.nextAtMs ?? 0))
    .slice(0, 2);

  // Pages are ordered by creation time. Older schedules can open sooner than this page's.
  const hasEarlier = typeof query.data?.next === 'string';
  const hasHeld = items.some((item) => item.state === 'held');
  const nextAtMs = upcoming[0]?.nextAtMs ?? null;

  if (upcoming.length === 0 && !hasHeld && !hasEarlier && !query.isError) {
    return null;
  }

  return (
    <section aria-label="Scheduled threads">
      <Disclosure
        detail={nextAtMs === null ? undefined : <ShownTime atMs={nextAtMs} />}
        label="Upcoming"
        open={query.isError || undefined}
      >
        <Stack gap="tight">
          <ReadProblem read={query}>The upcoming threads did not load.</ReadProblem>
          {query.data !== undefined && upcoming.length === 0 ? (
            <Empty>
              {hasHeld ? 'You have schedules on hold.' : 'Nothing pending in the latest schedules.'}
            </Empty>
          ) : null}
          <List aria-label="Upcoming threads" density="compact">
            {upcoming.map((item) => (
              <Row
                facts={item.nextAtMs === null ? null : <ShownTime atMs={item.nextAtMs} />}
                key={item.scheduleID}
                linkArea="row"
                title={
                  <Link search={{ schedule: item.scheduleID }} to={SCHEDULED_THREADS_PATH}>
                    <span className={css({ lineClamp: '2' })} title={item.message}>
                      {item.message}
                    </span>
                  </Link>
                }
              />
            ))}
          </List>
          <Inline>
            <PressLink
              arrow
              kind="plain"
              label="All schedules"
              size="small"
              to={SCHEDULED_THREADS_PATH}
            />
          </Inline>
        </Stack>
      </Disclosure>
    </section>
  );
}
