import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { buildSearchOptions } from '../act/build-search-options.ts';
import { runRead } from '../act/run-read.ts';
import { formatActor } from '../actors/format-actor.ts';
import { useActors } from '../actors/use-actors.ts';
import { Pressable } from '../design/pressable/pressable.tsx';
import { SearchField } from '../design/search-field/search-field.tsx';
import { SegmentedControl } from '../design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';
import { collectLatestRecords } from './collect-latest-records.ts';

const firstPage: number | null = null;
const pageSize = 200;
const searchDelayMs = 200;
const muted = css({ color: 'textMuted', fontSize: 'sm' });
const list = css({ display: 'flex', flexDirection: 'column' });

const filters = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  '& input, & select': { minHeight: '44px', fontSize: 'sm' },
  '& input[type=date]': { maxWidth: '100%', minWidth: '0', flex: '1 1 9rem' },
  '& select': {
    flex: '1 1 8rem',
    minWidth: '0',
    maxWidth: 'full',
    textOverflow: 'ellipsis',
  },
});

const tools = css({
  flexShrink: '0',
  display: 'grid',
  gridTemplateColumns: 'minmax(0,1fr)',
  gap: '3',
  borderBottomWidth: '1px',
  borderColor: 'border',
  paddingBottom: '3',
  '& form': { minWidth: '0', flex: '1' },
  '@media (min-width: 52rem)': {
    gridTemplateColumns: 'minmax(12rem,1fr) auto',
    alignItems: 'center',
    '& > div': { maxWidth: '31rem' },
  },
});

const states = [
  { label: 'All', value: false },
  { label: 'Still open', value: true },
] as const;

// What nixie did, newest first, with the rule behind each decision: the client shows it with no
// model in between.
export function ActivityPage(): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const [actorID, setActorID] = useState('');
  const [isOpenOnly, setOpenOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [day, setDay] = useState('');
  const hasFilters = query !== '' || day !== '' || isOpenOnly || actorID !== '';

  useEffect(() => {
    const words = draft.trim();

    return words === query
      ? undefined
      : nixie.startTimer(() => {
          setQuery(words);
        }, searchDelayMs);
  }, [draft, nixie, query]);

  const activity = useInfiniteQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'pages', query, isOpenOnly, day],
    ...buildSearchOptions(isOpenOnly, day),
    queryFn: (context) =>
      runRead(
        nixie,
        'kernel.activity',
        {
          limit: pageSize,
          ...readDayRange(day),
          newestFirst: true,
          ...(context.pageParam === null ? {} : { beforeSeq: context.pageParam }),
          ...(query === '' ? {} : { query }),
          ...(isOpenOnly ? { state: 'open' as const } : {}),
        },
        { signal: context.signal },
      ),
    initialPageParam: firstPage,
    getNextPageParam: (last) => (last.hasMore ? (last.nextBeforeSeq ?? undefined) : undefined),
  });

  const records = collectLatestRecords(activity.data?.pages.flatMap((read) => read.records) ?? []);

  const filtered =
    actorID === '' ? records : records.filter((record) => record.actorID === actorID);

  const people = new Set([
    actors.youID,
    ...actors.labels.keys(),
    ...records.map((record) => record.actorID),
  ]);

  if (actorID !== '') {
    people.add(actorID);
  }

  const choices = [...people].map((id) => ({
    id,
    label: formatActor(id, actors.youID, actors.labels),
  }));

  const emptyMessage = hasFilters ? 'No matching activity.' : 'Nothing has happened yet.';

  return (
    <main
      className={cx(
        pageStyles.page,
        css({ height: 'full', '@media (max-height: 35rem)': { height: 'auto' } }),
      )}
    >
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Activity</h1>
        <div className={css({ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '2' })}>
          {hasFilters ? (
            <Pressable
              type="button"
              kind="plain"
              size="small"
              icon="close"
              label="Clear filters"
              onClick={() => {
                setDraft('');
                setQuery('');
                setActorID('');
                setOpenOnly(false);
                setDay('');
              }}
            />
          ) : null}
          <Link className={pageStyles.sectionLink} to="/failures">
            What keeps failing
          </Link>
        </div>
      </div>
      <div className={tools}>
        <form
          role="search"
          onSubmit={(event) => {
            event.preventDefault();

            setQuery(draft.trim());
          }}
        >
          <SearchField
            enterKeyHint="search"
            label="Search activity"
            placeholder="Search activity"
            submitLabel="Search"
            words={draft}
            onSearch={(text) => {
              setDraft(text);

              if (text.trim() === '') {
                setQuery('');
              }
            }}
          />
        </form>
        <div className={filters}>
          <SegmentedControl
            label="Activity status"
            options={states}
            value={isOpenOnly}
            onChange={setOpenOnly}
          />
          <input
            type="date"
            aria-label="Date"
            value={day}
            onChange={(event) => {
              setDay(event.currentTarget.value);
            }}
          />
          <select
            aria-label="Who"
            value={actorID}
            onChange={(event) => {
              setActorID(event.currentTarget.value);
            }}
          >
            <option value="">Everyone</option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.label}
                {choices.some((other) => other.id !== choice.id && other.label === choice.label)
                  ? ` · ${choice.id}`
                  : ''}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div
        key={JSON.stringify([actorID, isOpenOnly, day])}
        aria-busy={activity.isPlaceholderData}
        className={css({
          minHeight: '9rem',
          overflowY: 'auto',
          scrollbarWidth: 'thin',
          paddingInline: '1',
          paddingBottom: '4',
        })}
      >
        {activity.isPending ? <p className={muted}>Loading the activity…</p> : null}
        {activity.isError ? (
          <p role="alert">
            The activity did not load. {describeRequestError(activity.error)}{' '}
            <button
              className={pageStyles.button}
              onClick={() => {
                void activity.refetch();
              }}
              type="button"
            >
              Load it again
            </button>
          </p>
        ) : null}
        {activity.isSuccess && !activity.isPlaceholderData && filtered.length === 0 ? (
          <p className={muted} role="status">
            {activity.hasNextPage ? 'No matches in the activity loaded so far.' : emptyMessage}
          </p>
        ) : null}
        <ol aria-label="Activity" className={list}>
          {filtered.map((record, index) => (
            <ActionRow
              actors={actors}
              key={record.id}
              record={record}
              previousAtMs={filtered[index - 1]?.atMs}
            />
          ))}
        </ol>
        {activity.hasNextPage ? (
          <button
            className={pageStyles.button}
            disabled={activity.isFetchingNextPage || activity.isPlaceholderData}
            onClick={() => {
              void activity.fetchNextPage();
            }}
            type="button"
          >
            {activity.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </button>
        ) : null}
      </div>
    </main>
  );
}

// Local midnight to the next midnight also covers days when the clocks change.
function readDayRange(day: string) {
  if (day === '') {
    return {};
  }

  const date = new Date(`${day}T00:00:00`);

  const fromMs = date.getTime();

  // Some zones skip midnight. Don't carry the adjusted hour into the following day.
  const toMs = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();

  return { fromMs, toMs };
}
