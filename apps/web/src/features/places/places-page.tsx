import { useInfiniteQuery, useIsMutating, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { runRead } from '../../system/act/run-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ADD_PLACE_KEY, PlaceForm } from './place-form.tsx';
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
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '3',
  paddingBlock: '2',
  backgroundColor: 'bg.page',
  position: 'sticky',
  top: '0',
  zIndex: '3',
  '& > form': { flex: '1 1 16rem', minWidth: '0' },
  '@media (max-width: 22rem)': {
    '& > [role=group]': { display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', width: 'full' },
  },
  '@media (max-height: 35rem)': { position: 'static' },
});

const searchDelayMs = 200;
const pageSize = 200;
const firstPage: string | null = null;

export function PlacesPage(): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const isSubmitting = useIsMutating({ mutationKey: ADD_PLACE_KEY }) > 0;
  const isCatchingUp = useCatchingUp('places.list');
  const [isAdding, setIsAdding] = useState(false);
  const addButton = useRef<HTMLButtonElement>(null);
  const [level, setLevel] = useState<Filter>('all');
  const [words, setWords] = useState('');
  const [query, setQuery] = useState('');
  const trimmed = words.trim();

  useEffect(
    () =>
      trimmed === query
        ? undefined
        : nixie.startTimer(() => {
            setQuery(trimmed);
          }, searchDelayMs),
    [nixie, query, trimmed],
  );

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
          kind={isAdding ? 'plain' : 'sky'}
          size="medium"
          label={isAdding ? 'Close form' : 'Add a place'}
          icon={isAdding ? 'close' : 'add'}
          aria-expanded={isAdding}
          disabled={isSubmitting}
          ref={addButton}
          onClick={() => {
            setIsAdding(!isAdding);
          }}
        />
      </header>
      <div
        className={css({
          textStyle: 'note',
          color: 'text.muted',
          '& details > p': { marginBottom: '2', maxWidth: '70ch' },
        })}
      >
        <p>
          Your rules decide what nixie can do at known places. With the starter rules, nixie can’t
          contact blocked places.
        </p>
        <details>
          <summary
            className={css({
              textStyle: 'noteStrong',
              color: 'text',
              cursor: 'pointer',
              paddingBlock: '3',
            })}
          >
            How do places work?
          </summary>
          <p>
            When you mark a place known, a rule can let nixie contact it without asking you. Remove
            it to stop counting it as known. Other rules can still allow contact.
          </p>
          <p>
            nixie can block a place or remove a known one. You’ll see the change in the
            conversation.
          </p>
          <p>
            You’ll find your own addresses and numbers under Yours. They come from your connected
            accounts.
          </p>
          <p>
            When you block a site, you also block its subdomains unless the site is a public suffix.
          </p>
        </details>
      </div>
      {isAdding ? (
        <PlaceForm
          isOff={isCatchingUp}
          shown={listed.data}
          onClose={() => {
            setIsAdding(false);
            addButton.current?.focus();
          }}
        />
      ) : null}
      <div className={filters}>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();

            setQuery(trimmed);
          }}
        >
          <SearchField
            label="Search places"
            placeholder="Search by name or place"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            words={words}
            onSearch={(next) => {
              setWords(next);

              if (next.trim() === '') {
                setQuery('');
              }
            }}
          />
        </form>
        <SegmentedControl<Filter>
          label="Show places"
          options={levels}
          value={level}
          onChange={(next) => {
            setLevel(next);
            setQuery(trimmed);
          }}
        />
      </div>
      {places.some((place) => place.level === 'blocked') ? (
        <p className={pageStyles.muted}>
          Unblocking a place asks for your passkey, whether you mark it known or remove it.
        </p>
      ) : null}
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
            isOff={isUpdating || listed.isRefetchError || isMissingCursor || query !== trimmed}
            key={place.placeID ?? `own ${place.place ?? ''}`}
            place={place}
          />
        ))}
      </ul>
      {isMissingCursor ? (
        <p role="alert">
          The list changed. Reload places to start again with the same filters.{' '}
          <button
            type="button"
            className={pageStyles.button}
            onClick={() => {
              void queryClient.resetQueries({ queryKey, exact: true });
            }}
          >
            Reload places
          </button>
        </p>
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
          disabled={listed.isFetching || listed.isRefetchError || listed.isPlaceholderData}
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
