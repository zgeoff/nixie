import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatMemoryMeta } from './format-memory-meta.ts';
import { formatSearchMode } from './format-search-mode.ts';
import { MemoryItemView } from './memory-item-view.tsx';

export interface MemorySearch {
  readonly query?: string;

  // the item the owner opened, by ID
  readonly item?: string;
}

export interface MemoryPageProps {
  readonly search: MemorySearch;
  readonly onSearch: (search: MemorySearch) => void;
}

// What nixie remembers. Search finds active items only, as memory's own search does; an item the
// owner retires stays open here, so they can restore it.
export function MemoryPage(props: MemoryPageProps): ReactNode {
  const search = props.search;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Memory</h1>
      {search.item === undefined ? null : (
        <MemoryItemView
          itemID={search.item}
          key={search.item}
          onClosed={() => {
            const remaining = search.query === undefined ? {} : { query: search.query };

            props.onSearch(remaining);
          }}
        />
      )}
      <MemorySearchForm
        onSearch={(query) => {
          props.onSearch({ query });
        }}
        query={search.query ?? ''}
      />
      {search.query === undefined ? (
        <p className={pageStyles.muted}>Search for words to see what nixie remembers.</p>
      ) : (
        <MemoryResults query={search.query} />
      )}
    </main>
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
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();

        if (query.trim() !== '') {
          props.onSearch(query.trim());
        }
      }}
      role="search"
    >
      <input
        aria-label="Words"
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder="Words to find"
        value={query}
      />
      <button className={pageStyles.button} type="submit">
        Search
      </button>
    </form>
  );
}

interface MemoryResultsProps {
  readonly query: string;
}

function MemoryResults(props: MemoryResultsProps): ReactNode {
  const nixie = useNixieClient();

  const found = useQuery(
    buildOperationQuery(nixie, 'memory.recall', { query: props.query, limit: 50 }),
  );

  if (found.isPending) {
    return <p className={pageStyles.muted}>Searching…</p>;
  }

  if (found.isError) {
    return <p role="alert">The search did not finish. {describeRequestError(found.error)}</p>;
  }

  const mode = formatSearchMode(found.data);

  return (
    <section aria-label="Search results">
      <h2 className={pageStyles.subheading}>Items that match “{props.query}”</h2>
      {mode === null ? null : <p className={pageStyles.muted}>{mode}</p>}
      {found.data.items.length === 0 ? (
        <p className={pageStyles.muted}>No active item matches.</p>
      ) : null}
      <ul className={pageStyles.list}>
        {found.data.items.map((item) => (
          <li aria-label={item.shortID} className={pageStyles.row} key={item.itemID}>
            <Link
              className={pageStyles.link}
              search={{ query: props.query, item: item.itemID }}
              to="/memory"
            >
              {item.gist === '' ? item.text : item.gist}
            </Link>
            <span className={pageStyles.muted}>{formatMemoryMeta(item)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
