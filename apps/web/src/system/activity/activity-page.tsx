import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { runRead } from '../act/run-read.ts';
import { useActors } from '../actors/use-actors.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';
import { collectLatestRecords } from './collect-latest-records.ts';

const firstPage: number | null = null;

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: '4',
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });
const muted = css({ color: 'textMuted', fontSize: 'sm' });
const list = css({ display: 'flex', flexDirection: 'column', fontSize: 'sm' });

const button = css({
  alignSelf: 'flex-start',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '1',
  paddingInline: '3',
});

// What nixie did, newest first, with the rule behind each decision: the client shows it with no
// model in between.
export function ActivityPage(): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();

  const activity = useInfiniteQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'pages'],
    queryFn: (context) => runRead(nixie, 'kernel.activity', buildPageInput(context.pageParam)),
    initialPageParam: firstPage,
    getNextPageParam: (last) => (last.hasMore ? (last.nextBeforeSeq ?? undefined) : undefined),
  });

  const records = collectLatestRecords(activity.data?.pages.flatMap((read) => read.records) ?? []);

  return (
    <main className={page}>
      <h1 className={heading}>Activity</h1>
      <p className={muted}>
        Everything nixie did, newest first, with the rule behind each decision. Open one to see what
        it was given and what came back.{' '}
        <Link className={pageStyles.link} to="/failures">
          What keeps failing
        </Link>
      </p>
      {activity.isPending ? <p className={muted}>Loading the activity…</p> : null}
      {activity.isError ? (
        <p role="alert">
          The activity did not load. {describeRequestError(activity.error)}{' '}
          <button
            onClick={() => {
              void activity.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {activity.isSuccess && records.length === 0 ? (
        <p className={muted}>Nothing has happened yet.</p>
      ) : null}
      <ol aria-label="Activity" className={list}>
        {records.map((record) => (
          <ActionRow actors={actors} key={record.id} record={record} />
        ))}
      </ol>
      {activity.hasNextPage ? (
        <button
          className={button}
          disabled={activity.isFetchingNextPage}
          onClick={() => {
            void activity.fetchNextPage();
          }}
          type="button"
        >
          {activity.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </main>
  );
}

const pageSize = 200;

function buildPageInput(beforeSeq: number | null): {
  readonly beforeSeq?: number;
  readonly newestFirst: true;
  readonly limit: number;
} {
  return beforeSeq === null
    ? { newestFirst: true, limit: pageSize }
    : { beforeSeq, newestFirst: true, limit: pageSize };
}
