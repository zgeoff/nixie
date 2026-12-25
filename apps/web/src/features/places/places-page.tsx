import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PlaceForm } from './place-form.tsx';
import { PlaceRow } from './place-row.tsx';
import { sortPlaces } from './sort-places.ts';

const pageSize = 200;
const firstPage: string | null = null;
const CLOSED_READ_MS = 10_000;

// The places you know and the ones nixie must never reach, with your own ones above them.
export function PlacesPage(): ReactNode {
  const nixie = useNixieClient();
  const isCatchingUp = useCatchingUp('places.list');
  const [mayLeaveQuotes, setMayLeaveQuotes] = useState(false);

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('places.list'), 'pages'],
    queryFn: (page) =>
      runRead(nixie, 'places.list', {
        limit: pageSize,
        ...(page.pageParam === null ? {} : { after: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextAfter,

    // No event of this feature says that the assistant is done in the browser.
    refetchInterval: (query) => (isClosed(query.state.data?.pages) ? CLOSED_READ_MS : false),
  });

  const pages = listed.data?.pages ?? [];
  const places = sortPlaces(pages.flatMap((page) => page.places));
  const isPageClosed = isClosed(pages);
  const isOff = isPageClosed || isCatchingUp;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Places</h1>
      <p className={pageStyles.muted}>
        nixie never reaches a place you block. Your rules decide what it may do with one you know.
      </p>
      {isPageClosed ? (
        <p role="alert">
          The assistant is acting in a browser, which could be showing this page. You can change
          places again when it's done.
        </p>
      ) : null}
      <PlaceForm isOff={isOff} shown={listed.data} />
      {mayLeaveQuotes ? <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p> : null}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the places…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The places did not load. {describeCallError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && places.length === 0 ? (
        <p className={pageStyles.muted}>No places yet.</p>
      ) : null}
      <ul aria-label="Places" className={pageStyles.list}>
        {places.map((place) => (
          <PlaceRow
            isOff={isOff}
            isPageClosed={isPageClosed}
            key={place.placeID ?? `own ${place.place ?? ''}`}
            onForgotten={setMayLeaveQuotes}
            place={place}
          />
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
          Show more places
        </button>
      ) : null}
    </main>
  );
}

type PlacesRead = OutputOf<'places.list'>;

function isClosed(pages: readonly PlacesRead[] | undefined): boolean {
  return pages?.at(-1)?.isPageClosed === true;
}
