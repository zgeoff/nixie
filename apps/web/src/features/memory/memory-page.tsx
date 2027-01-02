import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css, cx } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { runRead } from '../../system/act/run-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchForm } from '../../system/design/search-field/search-form.tsx';
import { SearchToolbar } from '../../system/design/search-field/search-toolbar.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { toWhoseInput } from '../../system/owners/to-whose-input.ts';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AllMemoryActions } from './all-memory-actions.tsx';
import { MEMORY_VIEWS, UNUSED_DAYS } from './constants.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { formatSearchMode } from './format-search-mode.ts';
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

const index = css({
  display: 'flex',
  flexDirection: 'column',
  minHeight: 0,
  gap: '3',
  flex: '1',
  '&[hidden]': { display: 'none' },
  '& > nav': { flexShrink: 0 },
  '& :is(label,select)': { maxWidth: 'full', minWidth: 0 },
});

// What nixie remembers. Search finds active items only, as memory's own search does, and the lists
// below it hold the rest.
export function MemoryPage(props: MemoryPageProps): ReactNode {
  const search = props.search;
  const main = useRef<HTMLElement>(null);
  const closing = useRef<string | undefined>(undefined);
  const scroller = useRef<HTMLDivElement>(null);
  const scrollTop = useRef(0);
  const [itemIDs, setItemIDs] = useState<ReadonlySet<string>>(new Set());

  useLayoutEffect(() => {
    if (search.item !== undefined) {
      closing.current = search.item;

      return;
    }

    const item = closing.current;

    if (item === undefined || main.current === null) {
      return;
    }

    closing.current = undefined;

    const links = main.current.querySelectorAll<HTMLAnchorElement>('a[data-memory-item]');
    const row = [...links].find((link) => link.dataset['memoryItem'] === item);
    const target = row ?? main.current.querySelector<HTMLInputElement>('input[type=search]');

    if (scroller.current !== null) {
      scroller.current.scrollTop = scrollTop.current;
    }

    target?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: 'nearest' });
  }, [search.item]);

  const onForgotten = (forgotten: readonly string[]): void => {
    setItemIDs((previous) => new Set([...previous, ...forgotten]));
  };

  return (
    <ForgottenItemsContext value={{ itemIDs, onForgotten }}>
      <main
        ref={main}
        className={cx(
          pageStyles.page,
          css({
            '&[data-list]': { height: 'full', '@media (max-height: 35rem)': { height: 'auto' } },
            '&[data-detail]': { maxWidth: '70rem' },
          }),
        )}
        data-list={search.item === undefined ? '' : undefined}
        data-detail={search.item === undefined ? undefined : ''}
      >
        <div className={pageStyles.rowHeader}>
          <h1 className={pageStyles.heading}>Memory</h1>
          <div className={pageStyles.actions}>
            {search.item === undefined ? (
              <AllMemoryActions />
            ) : (
              <Pressable
                kind="plain"
                size="small"
                label="Close"
                onClick={() => {
                  const { item: _item, ...remaining } = search;

                  props.onSearch(remaining);
                }}
              />
            )}
          </div>
        </div>
        {search.item === undefined ? null : (
          <MemoryItemView
            itemID={search.item}
            key={JSON.stringify([search.item, search.whose])}
            whose={search.whose}
          />
        )}
        <div className={index} hidden={search.item !== undefined}>
          <SearchToolbar
            search={
              <MemorySearchForm
                scope={JSON.stringify([
                  search.whose,
                  search.view,
                  search.topic,
                  search.subject,
                  search.item,
                ])}
                onSearch={(query) => {
                  props.onSearch({
                    ...(query === '' ? {} : { query }),
                    ...(search.item === undefined ? {} : { item: search.item }),
                    ...(search.whose === undefined ? {} : { whose: search.whose }),
                  });
                }}
                query={search.query ?? ''}
              />
            }
          >
            <WhoseFilter
              onChange={(whose) => {
                const { item: _item, whose: _whose, ...remaining } = search;

                props.onSearch({ ...remaining, ...(whose === undefined ? {} : { whose }) });
              }}
              whose={search.whose}
            />
          </SearchToolbar>
          <MemoryViews {...props} />
          <div
            ref={scroller}
            className={css({
              overflowY: 'auto',
              minHeight: '9rem',
              scrollbarWidth: 'thin',
              paddingInline: '1',
              paddingBottom: '4',
            })}
            onScroll={(event) => {
              if (search.item === undefined) {
                scrollTop.current = event.currentTarget.scrollTop;
              }
            }}
          >
            <MemoryShown search={search} />
          </div>
        </div>
      </main>
    </ForgottenItemsContext>
  );
}

const searchDelayMs = 200;

interface MemorySearchFormProps {
  readonly scope: string;
  readonly query: string;
  readonly onSearch: (query: string) => void;
}

function MemorySearchForm(props: MemorySearchFormProps): ReactNode {
  const [query, setQuery] = useState(props.query);
  const nixie = useNixieClient();
  const stop = useRef<(() => void) | undefined>(undefined);
  const sent = useRef(props.query);
  const scope = useRef(props.scope);

  // Keep the field mounted and the cursor in place as the URL catches up with typing.
  useEffect(() => {
    if (sent.current !== props.query || scope.current !== props.scope) {
      scope.current = props.scope;
      stop.current?.();
      sent.current = props.query;

      setQuery((draft) => (draft.trim() === props.query ? draft : props.query));
    }
  }, [props.query, props.scope]);

  useEffect(() => () => stop.current?.(), []);

  const submit = (text: string): void => {
    stop.current?.();
    const words = text.trim();

    if (words !== sent.current) {
      sent.current = words;

      props.onSearch(words);
    }
  };

  return (
    <SearchForm
      formLabel="Search memory"
      onSubmit={() => {
        submit(query);
      }}
      label="Words"
      placeholder="Search active memories"
      onSearch={(text) => {
        setQuery(text);
        stop.current?.();

        if (text.trim() === '') {
          submit(text);

          return;
        }

        stop.current = nixie.startTimer(() => {
          submit(text);
        }, searchDelayMs);
      }}
      words={query}
      submitLabel="Search"
    />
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
          className={css({ flex: '1', minWidth: '0', maxWidth: 'full' })}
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

  if (shown.query === undefined && shown.topic !== undefined) {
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

  if (shown.query === undefined && shown.view !== undefined) {
    return (
      <MemoryViewList
        key={`${shown.view}/${shown.whose ?? ''}`}
        view={shown.view}
        whose={shown.whose}
      />
    );
  }

  return <MemoryResults key={shown.whose ?? ''} query={shown.query} whose={shown.whose} />;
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

interface MemoryResultsProps {
  readonly query: string | undefined;
  readonly whose: string | undefined;
}

function MemoryResults(props: MemoryResultsProps): ReactNode {
  const nixie = useNixieClient();
  const enabled = useMemoryReadGate();
  const browsing = props.query === undefined;
  const [showOverview, setShowOverview] = useState(browsing);
  const input = { query: props.query ?? '', limit: 50, ...toWhoseInput(props.whose) };

  const found = useQuery({
    queryKey: [...buildOperationKey('memory.recall'), input],
    ...buildSearchOptions(props.whose),
    queryFn: (context) => runRead(nixie, 'memory.recall', input, { signal: context.signal }),
    enabled: browsing ? false : enabled,
  });

  if (showOverview !== browsing && (browsing || !found.isPending)) {
    setShowOverview(browsing);
  }

  if (props.query === undefined || (showOverview && found.isPending)) {
    return <MemoryOverview whose={props.whose} busy={!browsing} />;
  }

  if (found.isPending) {
    return <p className={pageStyles.muted}>Searching…</p>;
  }

  if (found.isError) {
    return (
      <div className={pageStyles.actions}>
        <p role="alert">The search did not finish. {describeRequestError(found.error)}</p>
        <Pressable
          size="small"
          kind="plain"
          label="Try again"
          onClick={() => {
            void found.refetch();
          }}
        />
      </div>
    );
  }

  if (found.data.kind !== 'recalled') {
    return null;
  }

  const mode = formatSearchMode(found.data);

  return (
    <section
      aria-label="Search results"
      aria-busy={found.isPlaceholderData}
      className={pageStyles.stack}
    >
      <h2 className={pageStyles.subheading}>
        {found.isPlaceholderData ? 'Searching…' : `Items that match “${props.query}”`}
      </h2>
      {found.data.items.length === input.limit ? (
        <p className={pageStyles.muted}>
          Showing the first {input.limit} matches. Add another word to narrow the list.
        </p>
      ) : null}
      {mode === null ? null : <p className={pageStyles.muted}>{mode}</p>}
      <MemoryRows
        isSearching={found.isPlaceholderData}
        empty={found.isPlaceholderData ? '' : 'No active item matches.'}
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

interface MemoryOverviewProps {
  readonly whose: string | undefined;
  readonly busy: boolean;
}

function MemoryOverview(props: MemoryOverviewProps): ReactNode {
  return (
    <div
      aria-busy={props.busy}
      inert={props.busy}
      className={css({
        display: 'grid',
        alignItems: 'start',
        gap: '6',
        gridTemplateColumns: { base: 'minmax(0, 1fr)', lg: 'minmax(0, 2fr) minmax(0, 1fr)' },
      })}
    >
      <MemoryList
        empty="Nothing is new in the last 7 days."
        search={props.whose === undefined ? {} : { whose: props.whose }}
        source={{ kind: 'state', state: 'new' }}
        title="New this week"
      />
      <MemoryTopics whose={props.whose} />
    </div>
  );
}
