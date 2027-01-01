import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { SCHEDULED_THREADS_PATH } from './constants.ts';

export function UpcomingThreads(): ReactNode {
  const query = useQuery(buildOperationQuery(useNixieClient(), 'conversation.list-schedules', {}));

  if (query.isError) {
    return (
      <Link to={SCHEDULED_THREADS_PATH} className={pageStyles.link}>
        Couldn’t load upcoming threads. Check schedules
      </Link>
    );
  }

  const upcoming =
    query.data?.items
      .filter((item) => item.state === 'scheduled' && item.nextAtMs !== null)
      .toSorted((left, right) => (left.nextAtMs ?? 0) - (right.nextAtMs ?? 0))
      .slice(0, 3) ?? [];

  if (upcoming.length === 0) {
    return null;
  }

  return (
    <section>
      <h3>Coming up</h3>
      {upcoming.map((item) => (
        <Link
          className={css({ display: 'block', paddingBlock: '2', _hover: { color: 'link' } })}
          key={item.scheduleID}
          to={SCHEDULED_THREADS_PATH}
          search={{ schedule: item.scheduleID }}
        >
          <div className={css({ truncate: true })}>{item.message}</div>
          <div className={pageStyles.muted}>
            {item.nextAtMs === null ? null : <ShownTime atMs={item.nextAtMs} />}
          </div>
        </Link>
      ))}
    </section>
  );
}
