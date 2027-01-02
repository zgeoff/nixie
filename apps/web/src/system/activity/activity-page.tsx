import {
  Empty,
  LoadMore,
  Loading,
  Page,
  PageHeader,
  SearchForm,
  SearchToolbar,
  SegmentedControl,
  Select,
  Stack,
  TextField,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { buildSearchOptions } from '../act/build-search-options.ts';
import { ReadProblem } from '../act/read-problem.tsx';
import { runRead } from '../act/run-read.ts';
import { useKeptMatches } from '../act/use-kept-matches.ts';
import { useListSearch } from '../act/use-list-search.ts';
import { formatActor } from '../actors/format-actor.ts';
import { useActors } from '../actors/use-actors.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { PressLink } from '../links/press-link.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';
import { collectLatestRecords } from './collect-latest-records.ts';

const pageSize = 200;

// The date and the person share a line on a phone.
const filters = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  maxWidth: 'min(100%, 31rem)',
  minWidth: '0',
  '& > [data-field]': { flex: '1 1 8rem' },

  // the whole of a date, with its calendar button
  '& > [data-field]:has(input)': { flexBasis: '9.4rem' },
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
    ...buildSearchOptions(props.actionID),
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

  const matches = useKeptMatches(activity, props.actionID);
  const pages = matches?.pages.flatMap((read) => read.records) ?? [];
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
  const isLinkedMissing = actionID !== undefined && linked.isSuccess && anchor === undefined;

  const isEmpty =
    actionID === undefined &&
    activity.isSuccess &&
    !activity.isPlaceholderData &&
    filtered.length === 0;

  const isLoading = activity.isPending || (activity.isPlaceholderData && filtered.length === 0);

  const clearFilters = (): void => {
    search.field.onSearch('');

    setActorID('');
    setOpenOnly(false);
    setDay('');
  };

  return (
    <Page>
      <PageHeader
        title="Activity"
        actions={
          <>
            {props.actionID === undefined ? null : (
              <PressLink kind="plain" label="Latest" search={{}} size="small" to="/activity" />
            )}
            {grouped ? null : (
              <PressLink
                arrow
                kind="plain"
                label="What keeps failing"
                size="small"
                to="/failures"
              />
            )}
          </>
        }
      />
      <SearchToolbar
        isSticky
        onClear={hasFilters ? clearFilters : undefined}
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
          <TextField
            label="Date"
            labelPlacement="hidden"
            type="date"
            value={day}
            onChange={(event) => {
              setDay(event.currentTarget.value);
            }}
          />
          <Select
            label="Who"
            labelPlacement="hidden"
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
          </Select>
        </div>
      </SearchToolbar>
      <Stack
        key={JSON.stringify([actorID, anchor?.id])}
        aria-busy={waiting || activity.isPlaceholderData}
      >
        {waiting ? <Loading>Loading the action…</Loading> : null}
        {actionID === undefined ? null : (
          <ReadProblem read={linked}>The action did not load.</ReadProblem>
        )}
        {isLinkedMissing ? <Empty isSearch>nixie has no record of this action.</Empty> : null}
        {!waiting && isLoading && anchor === undefined ? (
          <Loading>Loading the activity…</Loading>
        ) : null}
        {waiting || activity.isFetchNextPageError ? null : (
          <ReadProblem
            read={activity}
            showsEarlier={activity.data === undefined && filtered.length > 0}
          >
            The activity did not load.
          </ReadProblem>
        )}
        {isEmpty ? (
          <Empty isSearch>
            {activity.hasNextPage ? 'No matches in the activity loaded so far.' : emptyMessage}
          </Empty>
        ) : null}
        <ol aria-label="Activity">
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
          <LoadMore
            failure={
              activity.isFetchNextPageError
                ? `The next part did not load. ${describeRequestError(activity.error)}`
                : undefined
            }
            isLoading={activity.isFetchingNextPage || activity.isPlaceholderData}
            label="Load more"
            onLoad={() => {
              void activity.fetchNextPage();
            }}
          />
        ) : null}
      </Stack>
    </Page>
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
