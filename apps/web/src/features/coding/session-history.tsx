import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CodingLoadFailure } from './coding-load-failure.tsx';
import { formatSessionEvent } from './format-session-event.ts';
import type { SessionEvent } from './types.ts';

export interface SessionHistoryProps {
  readonly codingID: string;
}

const NEWEST: number | null = null;

// What nixie kept of a session, the newest first.
export function SessionHistory(props: SessionHistoryProps): ReactNode {
  const nixie = useNixieClient();

  const read = useInfiniteQuery({
    queryKey: [...buildOperationKey('coding.open'), 'history', props.codingID],
    queryFn: (page) =>
      runRead(nixie, 'coding.open', {
        codingID: props.codingID,
        ...(page.pageParam === null ? {} : { before: page.pageParam }),
      }),
    initialPageParam: NEWEST,
    getNextPageParam: (page) => page.next,
  });

  const events = (read.data?.pages ?? []).flatMap((page) => page.history);

  return (
    <section aria-label="Its history">
      <h2 className={pageStyles.subheading}>Its history</h2>
      {read.isPending ? <p className={pageStyles.muted}>Loading its history…</p> : null}
      {read.isError ? (
        <CodingLoadFailure
          error={read.error}
          onRetry={() => {
            void read.refetch();
          }}
          sentence="Its history did not load."
        />
      ) : null}
      {read.isSuccess && events.length === 0 ? (
        <p className={pageStyles.muted}>Nothing happened yet.</p>
      ) : null}
      <ul className={pageStyles.list}>
        {events.map((event) => (
          <HistoryRow event={event} key={event.eventID} />
        ))}
      </ul>
      {read.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={read.isFetchingNextPage}
          onClick={() => {
            void read.fetchNextPage();
          }}
          type="button"
        >
          Show earlier
        </button>
      ) : null}
    </section>
  );
}

interface HistoryRowProps {
  readonly event: SessionEvent;
}

const words = css({ whiteSpace: 'pre-wrap' });

function HistoryRow(props: HistoryRowProps): ReactNode {
  const event = props.event;

  return (
    <li className={pageStyles.row}>
      <span className={pageStyles.muted}>
        {formatSessionEvent(event.what)} · <ShownTime atMs={event.atMs} />
      </span>
      {event.text === null || event.text === '' ? null : (
        <p className={words}>{formatOutsideText(event.text)}</p>
      )}
    </li>
  );
}
