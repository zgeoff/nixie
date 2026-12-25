import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildNotesRead } from './build-notes-read.ts';
import type { NotesRead } from './build-notes-read.ts';
import type { NotebookSearch } from './types.ts';

export interface NotebookPageProps {
  readonly search: NotebookSearch;
  readonly onSearch: (search: NotebookSearch) => void;
}

const pageSize = 50;

type NoteSummary = OutputOf<'notebook.find'>[number];

type PageCursor = Pick<NoteSummary, 'editedAtMs' | 'noteID'>;

const firstPage: PageCursor | null = null;

// The notes nixie keeps, newest edit first. A private note is the assistant's, so it never shows.
export function NotebookPage(props: NotebookPageProps): ReactNode {
  const nixie = useNixieClient();
  const search = props.search;
  const read = buildNotesRead(search, pageSize);

  const notes = useInfiniteQuery({
    queryKey: ['operation', read.operation, read.input],
    queryFn: (context) => readNotes(nixie, read, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: pickNextPage,
  });

  const listed = (notes.data?.pages.flat() ?? []).filter(
    (note) => !note.isPrivate && note.state !== 'forgotten',
  );

  const isSearching = search.query !== undefined || search.tag !== undefined;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Notebook</h1>
      <NotebookSearchForm onSearch={props.onSearch} search={search} />
      {notes.isPending ? <p className={pageStyles.muted}>Loading notes…</p> : null}
      {notes.isError ? (
        <p role="alert">
          The notes did not load. {describeRequestError(notes.error)}{' '}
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
              {note.title === null || note.title === '' ? 'Untitled note' : note.title}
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

function readNotes(
  nixie: NixieClient,
  read: NotesRead,
  after: PageCursor | null,
): Promise<readonly NoteSummary[]> {
  const page = after === null ? {} : { after };

  return match(read)
    .with({ operation: 'notebook.list' }, (list) =>
      runRead(nixie, 'notebook.list', { ...list.input, ...page }),
    )
    .with({ operation: 'notebook.find' }, (find) =>
      runRead(nixie, 'notebook.find', { ...find.input, ...page }),
    )
    .exhaustive();
}

// A full page may have more after it, from the last note's edit time and ID.
function pickNextPage(last: readonly NoteSummary[]): PageCursor | undefined {
  const final = last.at(-1);

  if (last.length < pageSize || final === undefined) {
    return undefined;
  }

  return { editedAtMs: final.editedAtMs, noteID: final.noteID };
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
