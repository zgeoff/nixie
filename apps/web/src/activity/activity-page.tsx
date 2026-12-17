import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describeCallError } from '../errors/describe-call-error.ts';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatActivityEntry } from './format-activity-entry.ts';

const pageSize = 100;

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

const list = css({
  display: 'flex',
  flexDirection: 'column',
  fontSize: 'sm',
  '& > li': {
    borderBottomWidth: '1px',
    display: 'grid',
    gap: '1',
    gridTemplateColumns: { base: '1fr', md: '10rem 6rem 1fr' },
    overflowWrap: 'anywhere',
    paddingBlock: '2',
  },
});

const button = css({
  alignSelf: 'flex-start',
  borderColor: 'borderStrong',
  borderWidth: '1px',
  paddingBlock: '1',
  paddingInline: '3',
});

// What nixie did, in the log's order, with no words: the client shows it with no model in between.
export function ActivityPage(): ReactNode {
  const nixie = useNixieClient();

  const activity = useInfiniteQuery(
    nixie.queryUtils.activity.list.infiniteOptions({
      input: (afterSeq: number | null) =>
        afterSeq === null ? { limit: pageSize } : { afterSeq, limit: pageSize },
      initialPageParam: null,
      getNextPageParam: (last) => (last.entries.length < pageSize ? undefined : last.nextAfterSeq),
    }),
  );

  const entries = activity.data?.pages.flatMap((read) => read.entries) ?? [];

  return (
    <main className={page}>
      <h1 className={heading}>Activity</h1>
      <p className={muted}>
        Everything nixie recorded, oldest first. It shows what happened and never the words.
      </p>
      {activity.isPending ? <p className={muted}>Loading the activity…</p> : null}
      {activity.isError ? (
        <p role="alert">
          The activity did not load. {describeCallError(activity.error)}{' '}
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
      {activity.isSuccess && entries.length === 0 ? (
        <p className={muted}>Nothing has happened yet.</p>
      ) : null}
      <ol aria-label="Activity" className={list}>
        {entries.map((entry) => {
          const line = formatActivityEntry(entry);

          return (
            <li key={entry.seq}>
              <time className={muted} dateTime={new Date(entry.atMs).toISOString()}>
                {new Date(entry.atMs).toLocaleString(undefined, {
                  dateStyle: 'short',
                  timeStyle: 'medium',
                })}
              </time>
              <span>{line.who}</span>
              <span>
                {line.what} <span className={muted}>{line.subject}</span>
                {line.marks.length === 0 ? null : (
                  <span className={muted}> · {line.marks.join(', ')}</span>
                )}
              </span>
            </li>
          );
        })}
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
