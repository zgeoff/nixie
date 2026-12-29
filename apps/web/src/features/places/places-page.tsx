import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PlaceForm } from './place-form.tsx';
import { PlaceRow } from './place-row.tsx';
import { sortPlaces } from './sort-places.ts';

const pageSize = 200;
const firstPage: string | null = null;

// The places you know and the ones nixie must never reach, with your own ones above them.
export function PlacesPage(): ReactNode {
  const nixie = useNixieClient();
  const isCatchingUp = useCatchingUp('places.list');

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('places.list'), 'pages'],
    queryFn: (page) =>
      runRead(nixie, 'places.list', {
        detail: true,
        limit: pageSize,
        ...(page.pageParam === null ? {} : { after: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextAfter,
  });

  const pages = listed.data?.pages ?? [];
  const places = sortPlaces(pages.flatMap((page) => page.places));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Places</h1>
      <p className={pageStyles.muted}>
        nixie never reaches a place you block. Your rules decide what it may do with one you know.
        Unblocking a place asks for your passkey.
      </p>
      <PlaceForm isOff={isCatchingUp} shown={listed.data} />
      {listed.isPending ? <p className={pageStyles.muted}>Loading the places…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The places did not load. {describeRequestError(listed.error)}{' '}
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
            isOff={isCatchingUp}
            key={place.placeID ?? `own ${place.place ?? ''}`}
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
