import { Loading, Section, Stack } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { UNUSED_DAYS } from './constants.ts';
import { formatSearchMode } from './format-search-mode.ts';
import { MemoryList } from './memory-list.tsx';
import type { MemoryListProps } from './memory-list.tsx';
import { MemoryRows } from './memory-rows.tsx';
import { MemoryTopics } from './memory-topics.tsx';
import { toItemRow } from './to-memory-row.ts';
import type { MemoryResultsProps, MemorySearch, MemoryView } from './types.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';
import { useReadySignal } from './use-ready-signal.ts';

interface MemoryShownProps {
  // what the page lists, without the item it has open
  readonly search: MemorySearch;
}

// a quick answer changes the list before this shows
const waitingStyles = css({
  '&[aria-busy=true]': { opacity: '0.6', transition: 'opacity 150ms 200ms' },
});

// What the search or the filters find. The last list stays in view until the next one has loaded, and
// under the error of one that fails.
export function MemoryShown(props: MemoryShownProps): ReactNode {
  const search = props.search;
  const searchKey = formatSearchKey(search);
  const [loaded, setLoaded] = useState<MemorySearch | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const isFailed = failedKey === searchKey;
  const earlier = loaded === null || formatSearchKey(loaded) === searchKey ? null : loaded;

  if (failedKey !== null && !isFailed) {
    setFailedKey(null);
  }

  return (earlier === null ? [search] : [search, earlier]).map((shown) => {
    const isWaiting = shown === earlier && !isFailed;

    return (
      <div
        aria-busy={isWaiting}
        className={waitingStyles}
        hidden={earlier !== null && shown === search && !isFailed}
        inert={isWaiting}
        key={formatSearchKey(shown)}
      >
        <MemoryFound
          isWaiting={isWaiting}
          onSettled={(hasLoaded) => {
            if (shown === earlier) {
              return;
            }

            if (!hasLoaded) {
              setFailedKey(searchKey);
            }

            // Nothing on an earlier list says that it holds another agent's items.
            if (hasLoaded) {
              setLoaded(shown);
            } else if (loaded?.whose !== shown.whose) {
              setLoaded(null);
            }
          }}
          search={shown}
        />
      </div>
    );
  });
}

function formatSearchKey(search: MemorySearch): string {
  return JSON.stringify([search.query, search.topic, search.subject, search.view, search.whose]);
}

const lists = {
  active: {
    title: 'All active memories',
    empty: 'No active memories.',
    source: { kind: 'state', state: 'active' },
  },
  self: {
    title: "nixie's self-notes",
    empty: 'nixie noted nothing about itself.',
    source: { kind: 'self' },
  },
  ending: {
    title: 'Ending within 30 days',
    empty: 'No item ends in the next 30 days.',
    source: { kind: 'state', state: 'ending' },
  },
  unused: {
    title: `Unused for ${String(UNUSED_DAYS)} days`,
    empty: `No item in use has gone more than ${String(UNUSED_DAYS)} days without coming up.`,
    source: { kind: 'unused' },
  },
  retired: {
    title: 'Retired',
    empty: 'No item is retired.',
    source: { kind: 'state', state: 'retired' },
  },
  forgotten: {
    title: 'Forgotten',
    empty: 'You forgot no item.',
    source: { kind: 'state', state: 'forgotten' },
  },
} as const satisfies Record<MemoryView, Pick<MemoryListProps, 'empty' | 'source' | 'title'>>;

function MemoryFound(props: MemoryResultsProps): ReactNode {
  const search = props.search;

  if (search.query !== undefined) {
    return <MemoryMatches {...props} query={search.query} />;
  }

  if (search.topic !== undefined) {
    return (
      <MemoryList
        {...props}
        empty="No active item has this topic."
        source={{ kind: 'topic', topic: search.topic, subject: search.subject ?? null }}
        title={`Topic ${search.topic}`}
      />
    );
  }

  return search.view === undefined ? (
    <MemoryOverview {...props} />
  ) : (
    <MemoryList {...props} {...lists[search.view]} />
  );
}

interface MemoryMatchesProps extends MemoryResultsProps {
  readonly query: string;
}

const matchLimit = 50;

function MemoryMatches(props: MemoryMatchesProps): ReactNode {
  const nixie = useNixieClient();

  const found = useQuery({
    ...buildOperationQuery(nixie, 'memory.recall', {
      query: props.query,
      limit: matchLimit,
      ...toWhoseInput(props.search.whose),
    }),
    enabled: useMemoryReadGate(),
  });

  const matches = found.data?.kind === 'recalled' ? found.data : null;

  useReadySignal({ hasLoaded: found.data !== undefined, isError: found.isError }, props.onSettled);

  return (
    <Section
      detail={
        matches === null
          ? null
          : [
              matches.items.length === matchLimit
                ? `Showing the first ${matchLimit} matches. Add another word to narrow the list.`
                : null,
              formatSearchMode(matches),
            ]
              .filter((part) => part !== null)
              .join(' ')
      }
      title={`Items that match “${props.query}”`}
    >
      {found.isPending ? <Loading>Searching…</Loading> : null}
      <ReadProblem read={found}>The search did not finish.</ReadProblem>
      {matches === null ? null : (
        <MemoryRows
          empty="No active item matches."
          isWaiting={props.isWaiting}
          label="Matches"
          rows={matches.items.map((item) => toItemRow(item))}
          search={props.search}
        />
      )}
    </Section>
  );
}

function MemoryOverview(props: MemoryResultsProps): ReactNode {
  return (
    <div
      className={css({
        display: 'grid',
        alignItems: 'start',
        gap: '6',
        gridTemplateColumns: { base: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(0, 1fr)' },
      })}
    >
      <MemoryList
        {...props}
        empty="Nothing is new in the last 7 days."
        source={{ kind: 'state', state: 'new' }}
        title="New this week"
      />
      <Stack>
        <MemoryTopics whose={props.search.whose} />
      </Stack>
    </div>
  );
}
