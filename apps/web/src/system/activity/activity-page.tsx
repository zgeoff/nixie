import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css, cx } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { buildSearchOptions } from '../act/build-search-options.ts';
import { runRead } from '../act/run-read.ts';
import { useListSearch } from '../act/use-list-search.ts';
import { formatActor } from '../actors/format-actor.ts';
import { useActors } from '../actors/use-actors.ts';
import { Pressable } from '../design/pressable/pressable.tsx';
import { SearchForm } from '../design/search-field/search-form.tsx';
import { SearchToolbar } from '../design/search-field/search-toolbar.tsx';
import { SegmentedControl } from '../design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';
import { collectLatestRecords } from './collect-latest-records.ts';

const pageSize = 200;
const muted = css({ color: 'textMuted', fontSize: 'sm' });
const list = css({ display: 'flex', flexDirection: 'column' });

const filters = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  maxWidth: 'min(100%, 31rem)',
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
  borderBottomWidth: '1px',
  borderColor: 'border',
  paddingBottom: '3',
});

const states = [
  { label: 'All', value: false },
  { label: 'Still open', value: true },
] as const;

interface ActivityPageProps {
  readonly actionID?: string | undefined;
}

// What nixie did, newest first, with the rule behind each decision: the client shows it with no
// model in between.
export function ActivityPage(props: ActivityPageProps): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const grouped = useWebModules().some((module) => module.area !== undefined);
  const [actorID, setActorID] = useState('');
  const [isOpenOnly, setOpenOnly] = useState(false);
  const search = useListSearch();
  const query = search.query;
  const [day, setDay] = useState('');
  const hasFilters = query !== '' || day !== '' || isOpenOnly || actorID !== '';

  // A direct lookup includes routine reads and pending actions that the ordinary list omits.
  // Its cursor puts the next records immediately below it even years back in the log.
  const actionID = hasFilters ? undefined : props.actionID;
  const target = actionID === undefined ? {} : { actionID };

  const linked = useQuery({
    ...buildOperationQuery(nixie, 'kernel.activity', target),
    enabled: actionID !== undefined,
  });

  const waiting = actionID !== undefined && linked.isPending;
  const anchor = linked.data?.records.find((record) => record.id === actionID);
  const firstPage = anchor === undefined ? null : (linked.data?.nextBeforeSeq ?? null);

  const activity = useInfiniteQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'pages', query, isOpenOnly, day, firstPage],
    ...buildSearchOptions(isOpenOnly, day, actionID, String(firstPage)),
    enabled: !waiting,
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

  const pages = activity.data?.pages.flatMap((read) => read.records) ?? [];
  const listed = anchor === undefined ? pages : [anchor, ...pages];
  const records = collectLatestRecords(listed);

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
                search.field.onSearch('');

                setActorID('');
                setOpenOnly(false);
                setDay('');
              }}
            />
          ) : null}
          {props.actionID === undefined ? null : (
            <Link className={pageStyles.sectionLink} to="/activity" search={{}}>
              Latest
            </Link>
          )}
          {grouped ? null : (
            <Link className={pageStyles.sectionLink} to="/failures">
              What keeps failing
            </Link>
          )}
        </div>
      </div>
      <div className={tools}>
        <SearchToolbar
          search={
            <SearchForm
              label="Search activity"
              placeholder="Search summaries and results"
              submitLabel="Search"
              {...search.field}
            />
          }
        >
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
        </SearchToolbar>
      </div>
      <div
        key={JSON.stringify([actorID, isOpenOnly, day, anchor?.id])}
        aria-busy={waiting || activity.isPlaceholderData}
        className={css({
          minHeight: '9rem',
          overflowY: 'auto',
          scrollbarWidth: 'thin',
          paddingInline: '1',
          paddingBottom: '4',
        })}
      >
        {waiting ? (
          <p className={muted} role="status">
            Loading the action…
          </p>
        ) : null}
        {actionID !== undefined && linked.isError ? (
          <p role="alert">
            The action did not load. {describeRequestError(linked.error)}{' '}
            <button
              className={pageStyles.button}
              onClick={() => {
                void linked.refetch();
              }}
              type="button"
            >
              Retry action
            </button>
          </p>
        ) : null}
        {actionID !== undefined && linked.isSuccess && anchor === undefined ? (
          <p role="status">nixie has no record of this action.</p>
        ) : null}
        {!waiting && activity.isPending && anchor === undefined ? (
          <p className={muted}>Loading the activity…</p>
        ) : null}
        {!waiting && activity.isError ? (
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
        {actionID === undefined &&
        activity.isSuccess &&
        !activity.isPlaceholderData &&
        filtered.length === 0 ? (
          <p className={muted} role="status">
            {activity.hasNextPage ? 'No matches in the activity loaded so far.' : emptyMessage}
          </p>
        ) : null}
        <ol aria-label="Activity" className={list}>
          {waiting
            ? null
            : filtered.map((record, index) => (
                <ActionRow
                  actors={actors}
                  key={record.id}
                  isOpenAtFirst={record.id === anchor?.id}
                  record={record}
                  previousAtMs={filtered[index - 1]?.atMs}
                />
              ))}
        </ol>
        {!waiting && activity.hasNextPage ? (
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
