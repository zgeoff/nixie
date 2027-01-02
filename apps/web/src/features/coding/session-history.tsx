import { Dot, Empty, List, LoadMore, Loading, Row, Section } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatOutsideText } from '../../system/text/format-outside-text.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildSessionQuery } from './build-session-query.ts';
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
    <Section detail="Newest first" title="History">
      {read.isPending ? <Loading>Loading its history…</Loading> : null}
      {read.isFetchNextPageError ? null : (
        <ReadProblem read={read}>History did not load.</ReadProblem>
      )}
      {read.data !== undefined && !read.hasNextPage && events.length === 0 ? (
        <Empty>Nothing happened yet.</Empty>
      ) : null}
      {events.length === 0 ? null : (
        <List density="compact">
          {events.map((event) => (
            <HistoryRow event={event} key={event.eventID} />
          ))}
        </List>
      )}
      {read.hasNextPage ? (
        <LoadMore
          failure={
            read.isFetchNextPageError
              ? `Earlier events did not load. ${describeRequestError(read.error)}`
              : undefined
          }
          isLoading={read.isFetchingNextPage}
          label="Show earlier"
          onLoad={() => {
            void read.fetchNextPage();
          }}
        />
      ) : null}
    </Section>
  );
}

interface HistoryRowProps {
  readonly event: SessionEvent;
}

function HistoryRow(props: HistoryRowProps): ReactNode {
  const event = props.event;

  const hasIssue =
    event.what === 'blocked' || event.what === 'message-failed' || event.what === 'message-unsure';

  return (
    <Row
      facts={<ShownTime atMs={event.atMs} />}
      mark={hasIssue ? <Dot tone="yellow" /> : null}
      title={formatSessionEvent(event.what)}
    >
      {event.text === null || event.text === '' ? null : (
        <p className={css({ whiteSpace: 'pre-wrap' })}>{formatOutsideText(event.text)}</p>
      )}
    </Row>
  );
}
