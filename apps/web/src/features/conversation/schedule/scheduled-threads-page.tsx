import {
  Empty,
  List,
  LoadMore,
  Loading,
  Note,
  Page,
  PageHeader,
  TickRow,
} from '@heynixie/design-system';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../../system/act/read-problem.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { ScheduleRow } from './schedule-row.tsx';
import type { SchedulePageProps } from './types.ts';

export function ScheduledThreadsPage(props: SchedulePageProps): ReactNode {
  const firstPage: { readonly cursor?: string } = {};

  const listed = useInfiniteQuery({
    queryKey: buildOperationKey('conversation.list-schedules'),
    queryFn: (query) => props.readPage(query.pageParam.cursor),
    initialPageParam: firstPage,
    getNextPageParam: (page) => (page.next === null ? undefined : { cursor: page.next }),
  });

  const items = listed.data?.pages.flatMap((page) => page.items) ?? [];
  const focusScheduleID = props.focusScheduleID;
  const focused = useRef<string | undefined>(undefined);
  const [showAll, setShowAll] = useState(false);

  const visible = showAll
    ? items
    : items.filter((item) => item.state === 'scheduled' || item.state === 'held');

  const hasLinkedItem = items.some((item) => item.scheduleID === focusScheduleID);
  const hasVisible = visible.length > 0;
  const nextCursor = listed.data?.pages.at(-1)?.next ?? null;

  useEffect(() => {
    if (focusScheduleID === undefined) {
      focused.current = undefined;
    } else if (focusScheduleID !== focused.current && hasLinkedItem) {
      const target = document.querySelector<HTMLElement>(`#${CSS.escape(focusScheduleID)}`);

      if (target === null) {
        setShowAll(true);

        return;
      }

      focused.current = focusScheduleID;

      target.focus();
    }

    const needsMore = !hasVisible || (focusScheduleID !== undefined && !hasLinkedItem);

    if (needsMore && nextCursor !== null && !listed.isFetching && !listed.isError) {
      void listed.fetchNextPage();
    }
  }, [
    focusScheduleID,
    hasLinkedItem,
    hasVisible,
    showAll,
    nextCursor,
    listed.fetchNextPage,
    listed.isError,
    listed.isFetching,
  ]);

  const hasPageFailure = listed.isFetchNextPageError;

  return (
    <Page>
      <PageHeader
        actions={
          items.length > 0 ? (
            <TickRow isTicked={showAll} label="Show all" onTick={setShowAll} />
          ) : null
        }
        back={props.backLink}
        title="Scheduled threads"
      />
      {listed.isPending || (!hasVisible && listed.hasNextPage && !listed.isError) ? (
        <Loading>Loading schedules…</Loading>
      ) : null}
      {hasPageFailure ? null : <ReadProblem read={listed}>The schedules did not load.</ReadProblem>}
      {listed.data !== undefined && !listed.hasNextPage && !hasVisible ? (
        <Empty isSearch>
          {items.length === 0
            ? 'You have no scheduled threads. Ask an agent to start one with a message and a time.'
            : 'Nothing scheduled.'}
        </Empty>
      ) : null}
      {focusScheduleID !== undefined &&
      listed.data !== undefined &&
      !listed.hasNextPage &&
      !hasLinkedItem ? (
        <Note role="status">This schedule could not be found.</Note>
      ) : null}
      <List aria-label="Scheduled threads">
        {visible.map((item) => (
          <ScheduleRow item={item} key={item.scheduleID} page={props} />
        ))}
      </List>
      {listed.hasNextPage && (hasVisible || hasPageFailure) ? (
        <LoadMore
          failure={
            hasPageFailure
              ? `The older schedules did not load. ${describeRequestError(listed.error)}`
              : undefined
          }
          isLoading={listed.isFetching}
          label="Load more schedules"
          onLoad={() => {
            void listed.fetchNextPage();
          }}
        />
      ) : null}
    </Page>
  );
}
