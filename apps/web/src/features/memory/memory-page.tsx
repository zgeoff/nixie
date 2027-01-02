import {
  Page,
  PageHeader,
  SearchForm,
  SearchToolbar,
  Select,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BackLink } from '../../system/links/back-link.tsx';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
import { PAGE_SCROLL_ID } from '../../system/shell/constants.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { AllMemoryActions } from './all-memory-actions.tsx';
import { MEMORY_VIEWS } from './constants.ts';
import { ForgottenItemsContext } from './forgotten-items-context.ts';
import { MemoryItemView } from './memory-item-view.tsx';
import { MemoryShown } from './memory-shown.tsx';
import type { MemorySearch } from './types.ts';

export interface MemoryPageProps {
  readonly search: MemorySearch;
  readonly onSearch: (search: MemorySearch) => void;
}

// What nixie remembers. Search finds active items only, as memory's own search does, and the lists
// below it hold the rest. The list stays on the page while an item is open, so the way back finds it
// as it was.
export function MemoryPage(props: MemoryPageProps): ReactNode {
  const { item, ...list } = props.search;
  const main = useRef<HTMLElement>(null);
  const closing = useRef<string | undefined>(undefined);
  const scrollTop = useRef(0);
  const [itemIDs, setItemIDs] = useState<ReadonlySet<string>>(new Set());

  useLayoutEffect(() => {
    const panel = main.current?.closest(`[data-scroll-restoration-id="${PAGE_SCROLL_ID}"]`);

    if (item !== undefined) {
      closing.current = item;

      if (panel) {
        panel.scrollTop = 0;
      }

      return () => {};
    }

    if (closing.current !== undefined) {
      const links = main.current?.querySelectorAll<HTMLAnchorElement>('a[data-memory-item]') ?? [];
      const row = [...links].find((link) => link.dataset['memoryItem'] === closing.current);

      closing.current = undefined;

      if (panel) {
        panel.scrollTop = scrollTop.current;
      }

      const target = row ?? main.current?.querySelector<HTMLElement>('input[type=search]');

      target?.focus({ preventScroll: true });
      row?.closest('li')?.scrollIntoView({ block: 'nearest' });
    }

    const keep = (): void => {
      scrollTop.current = panel?.scrollTop ?? 0;
    };

    panel?.addEventListener('scroll', keep);

    return () => {
      panel?.removeEventListener('scroll', keep);
    };
  }, [item]);

  const onForgotten = (forgotten: readonly string[]): void => {
    setItemIDs((previous) => new Set([...previous, ...forgotten]));
  };

  return (
    <ForgottenItemsContext value={{ itemIDs, onForgotten }}>
      <Page ref={main} width={item === undefined ? 'wide' : 'split'}>
        {item === undefined ? (
          <PageHeader actions={<AllMemoryActions />} title="Memory" />
        ) : (
          <MemoryItemView
            back={<BackLink label="Back to memory" search={list} to="/memory" />}
            itemID={item}
            key={JSON.stringify([item, list.whose])}
            whose={list.whose}
          />
        )}
        <div hidden={item !== undefined}>
          <Stack>
            <SearchToolbar
              isSticky
              search={
                <MemorySearchForm
                  onSearch={(query) => {
                    props.onSearch({
                      ...(query === '' ? {} : { query }),
                      ...(item === undefined ? {} : { item }),
                      ...(list.whose === undefined ? {} : { whose: list.whose }),
                    });
                  }}
                  query={list.query ?? ''}
                  scope={JSON.stringify([list.whose, list.view, list.topic, list.subject, item])}
                />
              }
            >
              <MemoryViews onSearch={props.onSearch} search={list} />
              <WhoseFilter
                onChange={(whose) => {
                  const { whose: _whose, ...remaining } = list;

                  props.onSearch({ ...remaining, ...(whose === undefined ? {} : { whose }) });
                }}
                whose={list.whose}
              />
            </SearchToolbar>
            <MemoryShown search={list} />
          </Stack>
        </div>
      </Page>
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

  return (
    <>
      <div className={css({ md: { display: 'none' } })}>
        <Select
          label="Memory list"
          labelPlacement="side"
          missingOption={
            isFiltered
              ? {
                  value: 'filtered',
                  label: search.query === undefined ? 'Topic' : 'Search results',
                }
              : undefined
          }
          onChange={(event) => {
            const next = MEMORY_VIEWS.find((entry) => entry.view === event.currentTarget.value);
            const selection = next ? { ...kept, view: next.view } : kept;

            props.onSearch(selection);
          }}
          value={isFiltered ? 'filtered' : (search.view ?? '')}
        >
          <option value="">Overview</option>
          {MEMORY_VIEWS.map((entry) => (
            <option key={entry.view} value={entry.view}>
              {entry.label}
            </option>
          ))}
        </Select>
      </div>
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
