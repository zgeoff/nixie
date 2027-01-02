import {
  Empty,
  List,
  LoadMore,
  Loading,
  Page,
  PageHeader,
  Pressable,
  ReadFailure,
  SearchForm,
  SearchToolbar,
  SegmentedControl,
} from '@heynixie/design-system';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { useListSearch } from '../../system/act/use-list-search.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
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
    ...buildSearchOptions(),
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

  const isFailed = listed.isError && !listed.isFetchNextPageError && !isMissingCursor;
  const isUpdating = isCatchingUp || listed.isRefetching || listed.isPlaceholderData;
  const pages = useKeptMatches(listed)?.pages ?? [];
  const places = sortPlaces(pages.flatMap((page) => page.places));
  const total = pages.at(-1)?.total ?? 0;
  const isEmpty = listed.isSuccess && !listed.isPlaceholderData && total === 0;

  const count =
    listed.isSuccess && total > 0 ? formatCount({ shown: places.length, total, query }) : null;

  const settled = isUpdating
    ? 'Updating places… You can make changes once the list catches up.'
    : count;

  const progress = listed.isPlaceholderData ? 'Searching…' : settled;
  const status = listed.isPending ? 'Loading places…' : progress;

  return (
    <Page>
      <PageHeader
        actions={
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
        }
        title="Places"
      />
      <SearchToolbar
        isSticky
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
      {status === null ? null : <Loading>{status}</Loading>}
      {isFailed ? (
        <ReadProblem read={listed} showsEarlier={listed.data === undefined && places.length > 0}>
          The places did not load.
        </ReadProblem>
      ) : null}
      {isEmpty && (level !== 'all' || query !== '') ? (
        <Empty isSearch>No places match. Try another name or choose All.</Empty>
      ) : null}
      {isEmpty && level === 'all' && query === '' ? (
        <Empty title="No places yet">
          Add a site, email address or phone number to mark it known or block it.
        </Empty>
      ) : null}
      <List aria-busy={listed.isPlaceholderData} aria-label="Places">
        {places.map((place) => (
          <PlaceRow
            isOff={isUpdating || isFailed || isMissingCursor || search.isTyping}
            key={place.placeID ?? `own ${place.place ?? ''}`}
            place={place}
          />
        ))}
      </List>
      {isMissingCursor ? (
        <ReadFailure
          isRetrying={listed.isFetching}
          onRetry={() => {
            void queryClient.resetQueries({ queryKey, exact: true });
          }}
          retryLabel="Reload places"
        >
          The list changed. Reload it to start again with the same filters.
        </ReadFailure>
      ) : null}
      {listed.hasNextPage && !isMissingCursor && !isFailed ? (
        <LoadMore
          failure={
            listed.isFetchNextPageError
              ? `More places didn’t load. ${describeRequestError(listed.error)}`
              : undefined
          }
          isLoading={listed.isFetching || search.isTyping}
          label="Show more places"
          onLoad={() => {
            void listed.fetchNextPage();
          }}
        />
      ) : null}
      {isAdding ? (
        <PlaceForm
          isOff={isCatchingUp}
          shown={listed.data}
          onClose={() => {
            setIsAdding(false);
          }}
        />
      ) : null}
    </Page>
  );
}

interface CountFacts {
  readonly shown: number;
  readonly total: number;
  readonly query: string;
}

function formatCount(facts: CountFacts): string {
  const part = facts.shown < facts.total ? `${facts.shown} of ` : '';
  const noun = facts.total === 1 ? 'place' : 'places';
  const match = facts.query === '' ? '' : ` matching “${facts.query}”`;

  return `${part}${facts.total} ${noun}${match}`;
}
