import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildSessionQuery } from './build-session-query.ts';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { formatSessionEvent } from './format-session-event.ts';
import { readSession } from './read-session.ts';
import type { SessionEvent, SessionVisit } from './types.ts';

export interface SessionHistoryProps {
  readonly visit: SessionVisit;
}

const NEWEST: number | null = null;

// What nixie kept of a session, the newest first.
export function SessionHistory(props: SessionHistoryProps): ReactNode {
  const nixie = useNixieClient();

  const read = useInfiniteQuery({
    queryKey: [...buildOperationKey('coding.open'), 'history', props.visit],
    queryFn: async (page) => {
      const session = await readSession(nixie, {
        codingID: props.visit.codingID,
        ...(page.pageParam === null ? {} : { before: page.pageParam }),
      });

      // The whole page goes, and this read may be the first to learn it. A read of the session still on
      // its way may bring an answer from before the forget.
      if (session === null) {
        const queryKey = buildSessionQuery(nixie, props.visit).queryKey;

        await page.client.cancelQueries({ queryKey });

        page.client.setQueryData(queryKey, null);
      }

      return session;
    },
    initialPageParam: NEWEST,
    getNextPageParam: (page) => page?.next ?? null,
    gcTime: 0,
  });

  const events = (read.data?.pages ?? []).flatMap((page) => page?.history ?? []);

  return (
    <section aria-label="History" className={pageStyles.stack}>
      <ListHeading title="History" detail="Newest first" />
      {read.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading its history…
        </p>
      ) : null}
      {read.isSuccess && !read.hasNextPage && events.length === 0 ? (
        <p className={pageStyles.muted}>Nothing happened yet.</p>
      ) : null}
      <ul className={pageStyles.list}>
        {events.map((event) => (
          <HistoryRow event={event} key={event.eventID} />
        ))}
      </ul>
      {read.isError ? (
        <CodingLoadFailure
          error={read.error}
          onRetry={() => {
            if (read.isFetchNextPageError) {
              void read.fetchNextPage();
            } else {
              void read.refetch();
            }
          }}
          sentence={
            read.isFetchNextPageError ? 'Earlier events did not load.' : 'History did not load.'
          }
        />
      ) : null}
      {read.hasNextPage && !read.isFetchNextPageError ? (
        <Pressable
          kind="plain"
          size="medium"
          label="Show earlier"
          disabled={read.isFetchingNextPage}
          onClick={() => {
            void read.fetchNextPage();
          }}
        />
      ) : null}
    </section>
  );
}

interface HistoryRowProps {
  readonly event: SessionEvent;
}

const words = css({ whiteSpace: 'pre-wrap', textStyle: 'listWords', overflowWrap: 'anywhere' });

function HistoryRow(props: HistoryRowProps): ReactNode {
  const event = props.event;

  return (
    <li
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '2',
        paddingBlock: '3',
        paddingInlineStart: '4',
        borderInlineStartWidth: '2px',
        borderColor: 'border.slip',
        position: 'relative',
        _before: {
          content: '""',
          position: 'absolute',
          top: '1.15rem',
          left: '-6px',
          width: '10px',
          height: '10px',
          borderRadius: 'round',
          borderWidth: '1px',
          borderColor: 'border.block',
          backgroundColor: 'bright.sky',
        },
        '&[data-issue]::before': { backgroundColor: 'bright.pink' },
      })}
      data-issue={
        event.what === 'blocked' ||
        event.what === 'message-failed' ||
        event.what === 'message-unsure' ||
        undefined
      }
    >
      <span className={pageStyles.muted}>
        <strong className={css({ color: 'text', textStyle: 'noteStrong' })}>
          {formatSessionEvent(event.what)}
        </strong>{' '}
        · <ShownTime atMs={event.atMs} />
      </span>
      {event.text === null || event.text === '' ? null : (
        <p className={words}>{formatOutsideText(event.text)}</p>
      )}
    </li>
  );
}
