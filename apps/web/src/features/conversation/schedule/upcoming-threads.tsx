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
      <Link to={SCHEDULED_THREADS_PATH} className={pageStyles.sectionLink}>
        Couldn’t load upcoming threads. Check schedules
      </Link>
    );
  }

  const upcoming =
    query.data?.items
      .filter((item) => item.state === 'scheduled' && item.nextAtMs !== null)
      .toSorted((left, right) => (left.nextAtMs ?? 0) - (right.nextAtMs ?? 0))
      .slice(0, 2) ?? [];

  // Pages are ordered by creation time. Older schedules can open sooner than this page's.
  const hasEarlier = query.data !== undefined && query.data.next !== null;

  if (upcoming.length === 0 && !hasEarlier) {
    return null;
  }

  return (
    <section aria-label="Scheduled threads">
      <div>
        <h3>{hasEarlier ? 'Recent schedules' : 'Coming up'}</h3>
        <Link className={pageStyles.sectionLink} to={SCHEDULED_THREADS_PATH}>
          All schedules
        </Link>
      </div>
      {upcoming.map((item) => (
        <Link
          className={css({ display: 'block', paddingBlock: '2', _hover: { color: 'link' } })}
          key={item.scheduleID}
          to={SCHEDULED_THREADS_PATH}
          search={{ schedule: item.scheduleID }}
        >
          <div
            className={css({
              display: 'flex',
              alignItems: 'center',
              gap: '2',
              textStyle: 'noteStrong',
              color: 'text.muted',
            })}
          >
            <span
              aria-hidden="true"
              className={css({
                width: '10px',
                height: '10px',
                borderRadius: '3px',
                backgroundColor: 'bright.yellow',
                borderColor: 'border.block',
                borderWidth: '1px',
                transform: 'rotate(6deg)',
              })}
            />
            {item.nextAtMs === null ? null : <ShownTime atMs={item.nextAtMs} />}
          </div>
          <div
            title={item.message}
            className={css({ lineClamp: '2', textStyle: 'listWordsPhone', marginTop: '1' })}
          >
            {item.message}
          </div>
        </Link>
      ))}
    </section>
  );
}
