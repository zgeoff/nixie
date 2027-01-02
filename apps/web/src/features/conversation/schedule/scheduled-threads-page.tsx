import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { TickBox } from '../../../system/design/tick-box/tick-box.tsx';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { ScheduleRow } from './schedule-row.tsx';
import type { EditableRepeat, SchedulePageProps } from './types.ts';

export function ScheduledThreadsPage<Repeat extends EditableRepeat>(
  props: SchedulePageProps<Repeat>,
): ReactNode {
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

  return (
    <main className={pageStyles.page}>
      {props.backLink}
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Scheduled threads</h1>
        {items.length > 0 ? (
          <label className={pageStyles.check}>
            <TickBox label="Show all" isTicked={showAll} onTick={setShowAll} />
            Show all
          </label>
        ) : null}
      </div>
      {listed.isPending || (!hasVisible && listed.hasNextPage && !listed.isError) ? (
        <p role="status" className={pageStyles.muted}>
          Loading schedules…
        </p>
      ) : null}
      {listed.isError ? (
        <div role="alert" className={pageStyles.actions}>
          <p>
            {listed.isFetchNextPageError
              ? 'The older schedules did not load.'
              : 'The schedules did not load.'}{' '}
            {describeRequestError(listed.error)}
          </p>
          <Pressable
            kind="plain"
            size="small"
            label="Try again"
            disabled={listed.isFetching}
            onClick={() => {
              if (listed.isFetchNextPageError) {
                void listed.fetchNextPage();
              } else {
                void listed.refetch();
              }
            }}
          />
        </div>
      ) : null}
      {listed.isSuccess && !listed.hasNextPage && !hasVisible ? (
        <p role="status" className={pageStyles.muted}>
          {items.length === 0
            ? 'You have no scheduled threads. Ask an agent to start one with a message and a time.'
            : 'Nothing scheduled.'}
        </p>
      ) : null}
      {focusScheduleID !== undefined &&
      listed.isSuccess &&
      !listed.hasNextPage &&
      !hasLinkedItem ? (
        <p role="status">This schedule could not be found.</p>
      ) : null}
      <ul aria-label="Scheduled threads" className={pageStyles.list}>
        {visible.map((item) => (
          <ScheduleRow item={item} key={item.scheduleID} page={props} />
        ))}
      </ul>
      {hasVisible && listed.hasNextPage && !listed.isFetchNextPageError ? (
        <Pressable
          kind="plain"
          size="medium"
          label={listed.isFetchingNextPage ? 'Loading schedules…' : 'Load more schedules'}
          disabled={listed.isFetching}
          onClick={() => {
            void listed.fetchNextPage();
          }}
          type="button"
        />
      ) : null}
    </main>
  );
}
