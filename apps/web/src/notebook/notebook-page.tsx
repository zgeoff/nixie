import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../components/page-styles.ts';
import { ShownTime } from '../components/shown-time.tsx';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';

export interface NotebookSearch {
  readonly query?: string;
  readonly tag?: string;
  readonly retired?: boolean;
}

export interface NotebookPageProps {
  readonly search: NotebookSearch;
  readonly onSearch: (search: NotebookSearch) => void;
}

const pageSize = 50;

// The notes nixie keeps, newest edit first. A private note is the assistant's, so it never shows.
export function NotebookPage(props: NotebookPageProps): ReactNode {
  const nixie = useNixieClient();
  const search = props.search;

  const notes = useInfiniteQuery(
    nixie.queryUtils.notebook.list.infiniteOptions({
      input: (after: string | null) => ({
        ...(search.query === undefined ? {} : { query: search.query }),
        ...(search.tag === undefined ? {} : { tag: search.tag }),
        include: search.retired === true ? 'all' : 'current',
        limit: pageSize,
        ...(after === null ? {} : { after }),
      }),
      initialPageParam: null,
      getNextPageParam: (last) => last.next ?? undefined,
    }),
  );

  const listed = notes.data?.pages.flatMap((read) => read.notes) ?? [];
  const isSearching = search.query !== undefined || search.tag !== undefined;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Notebook</h1>
      <NotebookSearchForm onSearch={props.onSearch} search={search} />
      {notes.isPending ? <p className={pageStyles.muted}>Loading notes…</p> : null}
      {notes.isError ? (
        <p role="alert">
          The notes did not load. {describeCallError(notes.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void notes.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {notes.isSuccess && listed.length === 0 ? (
        <p className={pageStyles.muted}>
          {isSearching
            ? 'No note matches.'
            : 'No notes yet. Notes appear here when nixie writes one.'}
        </p>
      ) : null}
      <ul aria-label="Notes" className={pageStyles.list}>
        {listed.map((note) => (
          <li className={pageStyles.row} key={note.noteID}>
            <Link
              className={pageStyles.link}
              params={{ noteID: note.noteID }}
              to="/notebook/$noteID"
            >
              {note.title === '' ? 'Untitled note' : note.title}
            </Link>
            <span className={pageStyles.muted}>
              {[
                note.state === 'retired' ? 'Retired' : null,
                note.tags.length === 0 ? null : `Tags: ${note.tags.join(', ')}`,
                `version ${String(note.version)}`,
              ]
                .filter((part) => part !== null)
                .join(' · ')}
              {' · edited '}
              <ShownTime atMs={note.editedAtMs} />
            </span>
          </li>
        ))}
      </ul>
      {notes.hasNextPage ? (
        <button
          className={pageStyles.button}
          disabled={notes.isFetchingNextPage}
          onClick={() => {
            void notes.fetchNextPage();
          }}
          type="button"
        >
          {notes.isFetchingNextPage ? 'Loading…' : 'Load more'}
        </button>
      ) : null}
    </main>
  );
}

interface NotebookSearchFormProps {
  readonly search: NotebookSearch;
  readonly onSearch: (search: NotebookSearch) => void;
}

function NotebookSearchForm(props: NotebookSearchFormProps): ReactNode {
  const [query, setQuery] = useState(props.search.query ?? '');
  const [tag, setTag] = useState(props.search.tag ?? '');
  const retired = props.search.retired === true;

  const toSearch = (isRetired: boolean): NotebookSearch => ({
    ...(query.trim() === '' ? {} : { query: query.trim() }),
    ...(tag.trim() === '' ? {} : { tag: tag.trim() }),
    ...(isRetired ? { retired: true } : {}),
  });

  return (
    <form
      aria-label="Search notes"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSearch(toSearch(retired));
      }}
      role="search"
    >
      <input
        aria-label="Words"
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder="Words in a title, body or tag"
        value={query}
      />
      <input
        aria-label="Tag"
        onChange={(event) => {
          setTag(event.target.value);
        }}
        placeholder="Tag"
        value={tag}
      />
      <button className={pageStyles.button} type="submit">
        Search
      </button>
      <label className={pageStyles.check}>
        <input
          checked={retired}
          onChange={(event) => {
            props.onSearch(toSearch(event.target.checked));
          }}
          type="checkbox"
        />
        Show retired notes
      </label>
    </form>
  );
}
