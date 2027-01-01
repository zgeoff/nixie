import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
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

  useEffect(() => {
    if (focusScheduleID === undefined || focusScheduleID === focused.current) {
      focused.current = focusScheduleID;

      return;
    }

    const target = document.querySelector<HTMLElement>(`#${CSS.escape(focusScheduleID)}`);

    if (target !== null) {
      focused.current = focusScheduleID;

      target.focus();
    } else if (listed.hasNextPage && !listed.isFetching && !listed.isError) {
      void listed.fetchNextPage();
    }
  }, [
    focusScheduleID,
    listed.data,
    listed.fetchNextPage,
    listed.hasNextPage,
    listed.isError,
    listed.isFetching,
  ]);

  return (
    <main className={pageStyles.page}>
      {props.backLink}
      <h1 className={pageStyles.heading}>Scheduled threads</h1>
      <p className={pageStyles.muted}>
        Each opening starts a new thread. You’ll see the most recently set schedules first.
      </p>
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading schedules…
        </p>
      ) : null}
      {listed.isError ? (
        <p role="alert">
          {listed.isFetchNextPageError
            ? 'The older schedules did not load.'
            : 'The schedules did not load.'}{' '}
          {describeRequestError(listed.error)}{' '}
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
        </p>
      ) : null}
      {listed.isSuccess && items.length === 0 ? (
        <p className={pageStyles.muted}>
          You have no scheduled threads. Ask an agent to start one with a message and a time.
        </p>
      ) : null}
      {focusScheduleID !== undefined &&
      listed.isSuccess &&
      !listed.hasNextPage &&
      !items.some((item) => item.scheduleID === focusScheduleID) ? (
        <p role="status">This schedule could not be found.</p>
      ) : null}
      <ul aria-label="Scheduled threads" className={pageStyles.list}>
        {items.map((item) => (
          <ScheduleRow item={item} key={item.scheduleID} page={props} />
        ))}
      </ul>
      {listed.hasNextPage && !listed.isFetchNextPageError ? (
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
