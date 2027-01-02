import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { runRead } from '../../system/act/run-read.ts';
import { useListSearch } from '../../system/act/use-list-search.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchForm } from '../../system/design/search-field/search-form.tsx';
import { SearchToolbar } from '../../system/design/search-field/search-toolbar.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { PlaceForm } from './place-form.tsx';
import { PlaceRow } from './place-row.tsx';
import { sortPlaces } from './sort-places.ts';
import type { ListedPlace } from './types.ts';

type Filter = ListedPlace['level'] | 'all';

const levels = [
  { value: 'all', label: 'All' },
  { value: 'known', label: 'Known' },
  { value: 'blocked', label: 'Blocked' },
  { value: 'yours', label: 'Yours' },
] as const;

const filters = css({
  paddingBlock: '2',
  backgroundColor: 'bg.page',
  position: 'sticky',
  top: '0',
  zIndex: '3',
  '@media (max-width: 22rem)': {
    '& [role=group]': { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', width: 'full' },
  },
  '@media (max-height: 35rem)': { position: 'static' },
});

const pageSize = 200;
const firstPage: string | null = null;

export function PlacesPage(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('places.list');
  const [isAdding, setIsAdding] = useState(false);
  const [level, setLevel] = useState<Filter>('all');
  const search = useListSearch();
  const query = search.query;

  const input = {
    detail: true,
    limit: pageSize,
    ...(level === 'all' ? {} : { level }),
    ...(query === '' ? {} : { query }),
  } as const;

  const queryKey = [...buildOperationKey('places.list'), 'pages', input];

  const listed = useInfiniteQuery({
    queryKey,
    ...buildSearchOptions(level),
    queryFn: (page) =>
      runRead(nixie, 'places.list', {
        ...input,
        ...(page.pageParam === null ? {} : { after: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.nextAfter,
  });

  const isMissingCursor =
    listed.error instanceof ActionFailureError &&
    listed.error.result.kind === 'refused' &&
    pickField(listed.error.result.refusal, 'kind') === 'unknown-after';

  const isUpdating = isCatchingUp || listed.isRefetching || listed.isPlaceholderData;
  const pages = listed.data?.pages ?? [];
  const places = sortPlaces(pages.flatMap((page) => page.places));
  const total = pages.at(-1)?.total ?? 0;
  const isFiltered = level !== 'all' || query !== '';

  return (
    <main className={pageStyles.page}>
      <header className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Places</h1>
        <Pressable
          kind="sky"
          size="medium"
          label="Add a place"
          icon="add"
          aria-haspopup="dialog"
          onClick={() => {
            setIsAdding(true);
          }}
        />
      </header>
      {isAdding ? (
        <PlaceForm
          isOff={isCatchingUp}
          shown={listed.data}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
      <div className={filters}>
        <SearchToolbar
          search={
            <SearchForm
              label="Search places"
              placeholder="Search by name or place"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              {...search.field}
            />
          }
        >
          <SegmentedControl<Filter>
            label="Show places"
            options={levels}
            value={level}
            onChange={(next) => {
              setLevel(next);

              search.field.onSubmit();
            }}
          />
        </SearchToolbar>
      </div>
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading places…
        </p>
      ) : null}
      {isUpdating && !listed.isPlaceholderData ? (
        <p role="status" className={pageStyles.muted}>
          Updating places… You can make changes once the list catches up.
        </p>
      ) : null}
      {listed.isError && !listed.isFetchNextPageError && !isMissingCursor ? (
        <div className={pageStyles.stack}>
          <p role="alert">The places did not load. {describeRequestError(listed.error)}</p>
          <div className={pageStyles.actions}>
            <Pressable
              label="Load them again"
              kind="plain"
              size="small"
              onClick={() => {
                void listed.refetch();
              }}
            />
          </div>
        </div>
      ) : null}
      {listed.isSuccess && !listed.isPlaceholderData ? (
        <div role="status" className={pageStyles.muted}>
          {total > 0 ? (
            <p>
              {places.length < total ? `${places.length} of ` : ''}
              {total} {total === 1 ? 'place' : 'places'}
              {query === '' ? '' : ` matching “${query}”`}
            </p>
          ) : null}
          {total === 0 && isFiltered ? (
            <p>No places match. Try another name or choose All.</p>
          ) : null}
          {total === 0 && !isFiltered ? (
            <>
              <p className={pageStyles.subheading}>No places yet.</p>
              <p>Add a site, email address or phone number to mark it known or block it.</p>
            </>
          ) : null}
        </div>
      ) : null}
      {listed.isPlaceholderData ? (
        <p className={pageStyles.muted} role="status">
          Searching…
        </p>
      ) : null}
      <ul aria-busy={listed.isPlaceholderData} aria-label="Places" className={pageStyles.list}>
        {places.map((place) => (
          <PlaceRow
            isOff={isUpdating || listed.isRefetchError || isMissingCursor || search.isTyping}
            key={place.placeID ?? `own ${place.place ?? ''}`}
            place={place}
          />
        ))}
      </ul>
      {isMissingCursor ? (
        <div className={pageStyles.stack}>
          <p role="alert">The list changed. Reload places to start again with the same filters.</p>
          <div className={pageStyles.actions}>
            <Pressable
              label="Reload places"
              kind="plain"
              size="small"
              onClick={() => {
                void queryClient.resetQueries({ queryKey, exact: true });
              }}
            />
          </div>
        </div>
      ) : null}
      {listed.isFetchNextPageError && !isMissingCursor ? (
        <p role="alert">
          More places didn’t load. {describeRequestError(listed.error)} Try showing more places
          again.
        </p>
      ) : null}
      {listed.hasNextPage && !isMissingCursor ? (
        <button
          className={pageStyles.button}
          disabled={
            listed.isFetching ||
            listed.isRefetchError ||
            listed.isPlaceholderData ||
            search.isTyping
          }
          onClick={() => {
            void listed.fetchNextPage();
          }}
          type="button"
        >
          {listed.isFetchingNextPage ? 'Loading more places…' : 'Show more places'}
        </button>
      ) : null}
    </main>
  );
}
