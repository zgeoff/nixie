import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { runRead } from '../act/run-read.ts';
import { formatActor } from '../actors/format-actor.ts';
import { useActors } from '../actors/use-actors.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { ActionRow } from './action-row.tsx';
import { collectLatestRecords } from './collect-latest-records.ts';

const firstPage: number | null = null;
const pageSize = 200;

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '3xl',
  padding: { base: '4', md: '6' },
  width: '100%',
});

const muted = css({ color: 'textMuted', fontSize: 'sm' });
const list = css({ display: 'flex', flexDirection: 'column' });

const filters = css({
  alignItems: 'center',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '2',
  borderBottomWidth: '1px',
  paddingBottom: '4',
  '& select': { marginInlineStart: 'auto', maxWidth: '100%' },
});

const filter = css({
  borderRadius: 'full',
  fontFamily: 'name',
  fontSize: 'md',
  paddingBlock: '2',
  paddingInline: '3',
  _pressed: { backgroundColor: 'slip', fontWeight: 'semibold' },
  _hover: { backgroundColor: 'surface' },
});

// What nixie did, newest first, with the rule behind each decision: the client shows it with no
// model in between.
export function ActivityPage(): ReactNode {
  const nixie = useNixieClient();
  const actors = useActors();
  const [actorID, setActorID] = useState('');
  const [isOpenOnly, setOpenOnly] = useState(false);
  const [query, setQuery] = useState('');

  const activity = useInfiniteQuery({
    queryKey: [...buildOperationKey('kernel.activity'), 'pages', query, isOpenOnly],
    queryFn: (context) =>
      runRead(nixie, 'kernel.activity', {
        limit: pageSize,
        newestFirst: true,
        ...(context.pageParam === null ? {} : { beforeSeq: context.pageParam }),
        ...(query === '' ? {} : { query }),
        ...(isOpenOnly ? { state: 'open' as const } : {}),
      }),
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

  const emptyMessage =
    query === '' && !isOpenOnly && actorID === ''
      ? 'Nothing has happened yet.'
      : 'No matching activity.';

  return (
    <main className={page}>
      <h1 className={pageStyles.heading}>Activity</h1>
      <p className={muted}>
        Open an action to see what went in and what came back.{' '}
        <Link className={pageStyles.link} to="/failures">
          What keeps failing
        </Link>
      </p>
      <ActivitySearch onSearch={setQuery} />
      <div className={filters}>
        <button
          type="button"
          className={filter}
          aria-pressed={!isOpenOnly}
          onClick={() => {
            setOpenOnly(false);
          }}
        >
          All
        </button>
        <button
          type="button"
          className={filter}
          aria-pressed={isOpenOnly}
          onClick={() => {
            setOpenOnly(true);
          }}
        >
          Still open
        </button>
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
      {activity.isPending ? <p className={muted}>Loading the activity…</p> : null}
      {activity.isError ? (
        <p role="alert">
          The activity did not load. {describeRequestError(activity.error)}{' '}
          <button
            onClick={() => {
              void activity.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      ) : null}
      {activity.isSuccess && filtered.length === 0 ? (
        <p className={muted} role="status">
          {activity.hasNextPage ? 'No matches in the activity loaded so far.' : emptyMessage}
        </p>
      ) : null}
      <ol aria-label="Activity" className={list}>
        {filtered.map((record) => (
          <ActionRow actors={actors} key={record.id} record={record} />
        ))}
      </ol>
      {activity.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={activity.isFetchingNextPage}
          onClick={() => {
            void activity.fetchNextPage();
          }}
          type="button"
        >
          {activity.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </main>
  );
}

interface ActivitySearchProps {
  readonly onSearch: (query: string) => void;
}

function ActivitySearch(props: ActivitySearchProps): ReactNode {
  const [draft, setDraft] = useState('');

  return (
    <form
      className={pageStyles.form}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSearch(draft.trim());
      }}
    >
      <input
        aria-label="Search activity"
        placeholder="Search activity"
        type="search"
        value={draft}
        onChange={(event) => {
          const text = event.currentTarget.value;

          setDraft(text);

          if (text === '') {
            props.onSearch('');
          }
        }}
      />
      <button type="submit" className={pageStyles.button}>
        Search
      </button>
    </form>
  );
}
