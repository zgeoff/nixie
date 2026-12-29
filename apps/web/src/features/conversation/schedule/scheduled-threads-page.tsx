import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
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
      <h1 className={pageStyles.heading}>Scheduled threads</h1>
      {props.backLink}
      {listed.isPending ? <p className={pageStyles.muted}>Loading schedules…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The schedules did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Try again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && items.length === 0 ? (
        <p className={pageStyles.muted}>You have no scheduled threads.</p>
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
      {listed.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={listed.isFetchingNextPage}
          onClick={() => {
            void listed.fetchNextPage();
          }}
          type="button"
        >
          Load more schedules
        </button>
      ) : null}
    </main>
  );
}
