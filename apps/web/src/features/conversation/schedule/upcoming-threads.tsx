import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../../system/act/build-operation-query.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ShownTime } from '../../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { SCHEDULED_THREADS_PATH } from './constants.ts';

export function UpcomingThreads(): ReactNode {
  const query = useQuery(buildOperationQuery(useNixieClient(), 'conversation.list-schedules', {}));
  const items = query.isSuccess ? query.data.items : [];

  const upcoming = items
    .filter((item) => item.state === 'scheduled' && item.nextAtMs !== null)
    .toSorted((left, right) => (left.nextAtMs ?? 0) - (right.nextAtMs ?? 0))
    .slice(0, 2);

  // Pages are ordered by creation time. Older schedules can open sooner than this page's.
  const hasEarlier = query.isSuccess && query.data.next !== null;
  const hasHeld = items.some((item) => item.state === 'held');

  return (
    <section aria-label="Scheduled threads">
      <div>
        <h3>{hasEarlier ? 'Recent schedules' : 'Coming up'}</h3>
        <Link className={pageStyles.sectionLink} to={SCHEDULED_THREADS_PATH}>
          All schedules
        </Link>
      </div>
      {query.isPending ? <p className={pageStyles.muted}>Loading schedules…</p> : null}
      {query.isError ? <p className={pageStyles.muted}>Couldn’t load upcoming threads.</p> : null}
      {query.isSuccess && upcoming.length === 0 ? (
        <p className={pageStyles.muted}>{describeEmpty(hasHeld, hasEarlier)}</p>
      ) : null}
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

function describeEmpty(hasHeld: boolean, hasEarlier: boolean): string {
  if (hasHeld) {
    return 'You have schedules on hold.';
  }

  return hasEarlier ? 'Nothing pending in the latest schedules.' : 'Nothing scheduled.';
}
