import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { MEMORY_VIEWS, UNUSED_DAYS } from './constants.ts';
import { ForgetEverything } from './forget-everything.tsx';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatSearchMode } from './format-search-mode.ts';
import { MemoryExport } from './memory-export.tsx';
import { MemoryItemView } from './memory-item-view.tsx';
import { MemoryList } from './memory-list.tsx';
import { MemoryRows } from './memory-rows.tsx';
import { MemoryTopics } from './memory-topics.tsx';
import { toItemRow } from './to-memory-row.ts';
import type { MemorySearch, MemoryView } from './types.ts';
import { useMemoryReadGate } from './use-memory-read-gate.ts';

export interface MemoryPageProps {
  readonly search: MemorySearch;
  readonly onSearch: (search: MemorySearch) => void;
}

const filters = css({
  alignItems: 'center',
  backgroundColor: 'canvas',
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  paddingBlock: '2',
  position: 'sticky',
  top: '0',
  zIndex: '3',
  '& form': { flex: '1 1 17rem', minWidth: '0' },
  '& label': { maxWidth: '100%' },
  '& select': { minWidth: '0' },
  '@media (max-height: 35rem)': { position: 'static' },
});

// What nixie remembers. Search finds active items only, as memory's own search does, and the lists
// below it hold the rest.
export function MemoryPage(props: MemoryPageProps): ReactNode {
  const search = props.search;
  const [itemIDs, setItemIDs] = useState<ReadonlySet<string>>(new Set());

  const onForgotten = (forgotten: readonly string[]): void => {
    setItemIDs((previous) => new Set([...previous, ...forgotten]));
  };

  return (
    <ForgottenItemsContext value={{ itemIDs, onForgotten }}>
      <main className={pageStyles.page}>
        <h1 className={pageStyles.heading}>Memory</h1>
        {search.item === undefined ? null : (
          <MemoryItemView
            itemID={search.item}
            key={search.item}
            onClosed={() => {
              const { item: _item, ...remaining } = search;

              props.onSearch(remaining);
            }}
          />
        )}
        <div className={filters}>
          <MemorySearchForm
            key={search.query ?? ''}
            onSearch={(query) => {
              props.onSearch({
                ...(query === '' ? {} : { query }),
                ...(search.whose === undefined ? {} : { whose: search.whose }),
              });
            }}
            query={search.query ?? ''}
          />
          <WhoseFilter
            onChange={(whose) => {
              const { item: _item, whose: _whose, ...remaining } = search;

              props.onSearch({ ...remaining, ...(whose === undefined ? {} : { whose }) });
            }}
            whose={search.whose}
          />
        </div>
        <MemoryViews {...props} />
        <MemoryShown search={search} />
        <div
          className={css({
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '3',
            borderTopWidth: '1px',
            paddingTop: '4',
            marginTop: '3',
            justifyContent: 'space-between',
          })}
        >
          <MemoryExport />
          <ForgetEverything />
        </div>
      </main>
    </ForgottenItemsContext>
  );
}

interface MemorySearchFormProps {
  readonly query: string;
  readonly onSearch: (query: string) => void;
}

function MemorySearchForm(props: MemorySearchFormProps): ReactNode {
  const [query, setQuery] = useState(props.query);

  return (
    <form
      aria-label="Search memory"
      className={css({ display: 'flex', gap: '12px', alignItems: 'center' })}
      onSubmit={(event) => {
        event.preventDefault();

        // an empty box ends a search, and does nothing without one
        if (query.trim() !== '' || props.query !== '') {
          props.onSearch(query.trim());
        }
      }}
      role="search"
    >
      <SearchField
        label="Words"
        placeholder="Search active memories"
        onSearch={setQuery}
        words={query}
        submitLabel="Search"
      />
    </form>
  );
}

const tab = css({
  borderRadius: 'full',
  color: 'textMuted',
  flexShrink: '0',
  fontFamily: 'name',
  fontWeight: 'semibold',
  paddingBlock: '2',
  paddingInline: '3',
  _hover: { color: 'text' },
  '&[aria-current=page]': { backgroundColor: 'slip', color: 'text' },
});

function MemoryViews(props: MemoryPageProps): ReactNode {
  const search = props.search;
  const kept = search.whose === undefined ? {} : { whose: search.whose };
  const isFiltered = search.query !== undefined || search.topic !== undefined;
  const current = isFiltered ? 'filtered' : (search.view ?? '');

  return (
    <>
      <label
        className={css({
          display: { base: 'flex', md: 'none' },
          alignItems: 'center',
          gap: '3',
          textStyle: 'menuGroup',
        })}
      >
        Memory list
        <select
          className={css({ flex: '1' })}
          value={current}
          onChange={(event) => {
            const next = MEMORY_VIEWS.find((entry) => entry.view === event.currentTarget.value);
            const selection = next ? { ...kept, view: next.view } : kept;

            props.onSearch(selection);
          }}
        >
          {isFiltered ? (
            <option disabled value="filtered">
              {search.query === undefined ? 'Topic' : 'Search results'}
            </option>
          ) : null}
          <option value="">Overview</option>
          {MEMORY_VIEWS.map((entry) => (
            <option key={entry.view} value={entry.view}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      <nav
        aria-label="Lists"
        className={css({ display: { base: 'none', md: 'flex' }, flexWrap: 'wrap', gap: '1' })}
      >
        <Link activeOptions={{ exact: true }} className={tab} search={kept} to="/memory">
          Overview
        </Link>
        {MEMORY_VIEWS.map((one) => (
          <Link className={tab} key={one.view} search={{ view: one.view, ...kept }} to="/memory">
            {one.label}
          </Link>
        ))}
      </nav>
    </>
  );
}

interface MemoryShownProps {
  readonly search: MemorySearch;
}

function MemoryShown(props: MemoryShownProps): ReactNode {
  const { item: _item, ...shown } = props.search;

  if (shown.query !== undefined) {
    return (
      <MemoryResults
        key={`${shown.query}/${shown.whose ?? ''}`}
        query={shown.query}
        whose={shown.whose}
      />
    );
  }

  if (shown.topic !== undefined) {
    return (
      <MemoryList
        empty="No active item has this topic."
        key={`${shown.subject ?? ''}/${shown.topic}/${shown.whose ?? ''}`}
        search={shown}
        source={{ kind: 'topic', topic: shown.topic, subject: shown.subject ?? null }}
        title={`Topic ${shown.topic}`}
      />
    );
  }

  if (shown.view !== undefined) {
    return (
      <MemoryViewList
        key={`${shown.view}/${shown.whose ?? ''}`}
        view={shown.view}
        whose={shown.whose}
      />
    );
  }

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
        empty="Nothing is new in the last 7 days."
        key={shown.whose ?? ''}
        search={shown}
        source={{ kind: 'state', state: 'new' }}
        title="New this week"
      />
      <MemoryTopics whose={shown.whose} />
    </div>
  );
}

interface MemoryResultsProps {
  readonly query: string;
  readonly whose: string | undefined;
}

function MemoryResults(props: MemoryResultsProps): ReactNode {
  const nixie = useNixieClient();
  const enabled = useMemoryReadGate();

  const found = useQuery({
    ...buildOperationQuery(nixie, 'memory.recall', {
      query: props.query,
      limit: 50,
      ...toWhoseInput(props.whose),
    }),
    enabled,
  });

  if (found.isPending) {
    return <p className={pageStyles.muted}>Searching…</p>;
  }

  if (found.isError) {
    return <p role="alert">The search did not finish. {describeRequestError(found.error)}</p>;
  }

  if (found.data.kind !== 'recalled') {
    return null;
  }

  const mode = formatSearchMode(found.data);

  return (
    <section aria-label="Search results">
      <h2 className={pageStyles.subheading}>Items that match “{props.query}”</h2>
      {mode === null ? null : <p className={pageStyles.muted}>{mode}</p>}
      <MemoryRows
        empty="No active item matches."
        label="Matches"
        rows={found.data.items.map((item) => toItemRow(item))}
        search={{
          query: props.query,
          ...(props.whose === undefined ? {} : { whose: props.whose }),
        }}
      />
    </section>
  );
}

interface MemoryViewListProps {
  readonly view: MemoryView;
  readonly whose: string | undefined;
}

function MemoryViewList(props: MemoryViewListProps): ReactNode {
  const search = {
    view: props.view,
    ...(props.whose === undefined ? {} : { whose: props.whose }),
  };

  return match(props.view)
    .with('active', (state) => (
      <MemoryList
        empty="No active memories."
        search={search}
        source={{ kind: 'state', state }}
        title="All active memories"
      />
    ))
    .with('self', () => (
      <MemoryList
        empty="nixie noted nothing about itself."
        search={search}
        source={{ kind: 'self' }}
        title="nixie's self-notes"
      />
    ))
    .with('ending', (state) => (
      <MemoryList
        empty="No item ends in the next 30 days."
        search={search}
        source={{ kind: 'state', state }}
        title="Ending within 30 days"
      />
    ))
    .with('unused', () => (
      <MemoryList
        empty={`No item in use has gone more than ${String(UNUSED_DAYS)} days without coming up.`}
        search={search}
        source={{ kind: 'unused' }}
        title={`Unused for ${String(UNUSED_DAYS)} days`}
      />
    ))
    .with('retired', (state) => (
      <MemoryList
        empty="No item is retired."
        search={search}
        source={{ kind: 'state', state }}
        title="Retired"
      />
    ))
    .with('forgotten', (state) => (
      <MemoryList
        empty="You forgot no item."
        search={search}
        source={{ kind: 'state', state }}
        title="Forgotten"
      />
    ))
    .exhaustive();
}
