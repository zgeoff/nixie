import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { NixieClient } from '../../system/types.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildNotesRead } from './build-notes-read.ts';
import type { NotesRead } from './build-notes-read.ts';
import { OWN_NOTES_LABEL } from './constants.ts';
import { findNoteSearchProblem } from './find-note-search-problem.ts';
import { parseNoteTags } from './parse-note-tags.ts';
import type { NotebookSearch } from './types.ts';

export interface NotebookPageProps {
  readonly search: NotebookSearch;
  readonly onSearch: (search: NotebookSearch) => void;
}

// The notes nixie keeps: the best match first when you look for words, or else the newest edit.
export function NotebookPage(props: NotebookPageProps): ReactNode {
  const search = props.search;
  const read = buildNotesRead(search);
  const isSearching = search.query !== undefined || search.tags !== undefined;

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Notebook</h1>
      <Link className={pageStyles.link} to="/notebook/check">
        Check
      </Link>
      <NotebookSearchForm
        onSearch={(next) => {
          props.onSearch({
            ...next,
            ...(search.whose === undefined ? {} : { whose: search.whose }),
          });
        }}
        search={search}
      />
      <WhoseFilter
        onChange={(whose) => {
          const { whose: _whose, ...remaining } = search;

          props.onSearch({ ...remaining, ...(whose === undefined ? {} : { whose }) });
        }}
        whose={search.whose}
      />
      {read.operation === 'notebook.list' && !isSearching ? (
        <>
          <NotesResults
            empty="No notes to show."
            label="Notes"
            read={{ ...read, input: { ...read.input, isPrivate: false } }}
          />
          <section aria-labelledby="assistant-notes-heading">
            <h2 className={pageStyles.subheading} id="assistant-notes-heading">
              {OWN_NOTES_LABEL}
            </h2>
            <NotesResults
              empty={
                search.whose === undefined
                  ? 'The assistant has no notes of its own.'
                  : 'No notes to show.'
              }
              label={OWN_NOTES_LABEL}
              read={{ ...read, input: { ...read.input, isPrivate: true } }}
            />
          </section>
        </>
      ) : (
        <NotesResults empty="No note matches." label="Notes" read={read} marksOwnNotes />
      )}
    </main>
  );
}

interface NotebookSearchFormProps {
  readonly search: NotebookSearch;
  readonly onSearch: (search: NotebookSearch) => void;
}

function NotebookSearchForm(props: NotebookSearchFormProps): ReactNode {
  const [query, setQuery] = useState(props.search.query ?? '');
  const [tags, setTags] = useState(props.search.tags ?? '');
  const [problem, setProblem] = useState<string | null>(null);
  const showsRetired = props.search.retired === true;

  const openSearch = (retired: boolean): void => {
    const words = query.trim();
    const found = findNoteSearchProblem(words, parseNoteTags(tags));

    setProblem(found);

    if (found === null) {
      props.onSearch({
        ...(words === '' ? {} : { query: words }),
        ...(tags.trim() === '' ? {} : { tags: tags.trim() }),
        ...(retired ? { retired: true } : {}),
      });
    }
  };

  return (
    <form
      aria-label="Search notes"
      className={pageStyles.form}
      onSubmit={(event) => {
        event.preventDefault();

        openSearch(showsRetired);
      }}
      role="search"
    >
      <input
        aria-label="Words"
        onChange={(event) => {
          setQuery(event.target.value);
        }}
        placeholder="Words, or what the note is about"
        value={query}
      />
      <input
        aria-label="Tags"
        onChange={(event) => {
          setTags(event.target.value);
        }}
        placeholder="Tags, split by commas"
        value={tags}
      />
      <button className={pageStyles.button} type="submit">
        Search
      </button>
      <label className={pageStyles.check}>
        <input
          checked={showsRetired}
          onChange={(event) => {
            openSearch(event.target.checked);
          }}
          type="checkbox"
        />
        Show retired
      </label>
      {problem === null ? null : <p role="alert">{problem}</p>}
    </form>
  );
}

interface NotesResultsProps {
  readonly read: NotesRead;
  readonly empty: string;
  readonly label: string;
  readonly marksOwnNotes?: true;
}

const firstPage: string | number | null = null;

function NotesResults(props: NotesResultsProps): ReactNode {
  const nixie = useNixieClient();
  const read = props.read;

  const notes = useInfiniteQuery({
    queryKey: [...buildOperationKey(read.operation), read.input],
    queryFn: (context) => readNotes(nixie, read, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.next,
  });

  const pages = notes.data?.pages ?? [];
  const listed = pages.flatMap((page) => page.notes);

  return (
    <>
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
      <SearchReach reach={pages[0]?.reach ?? 'whole'} />
      {notes.isSuccess && listed.length === 0 ? (
        <p className={pageStyles.muted}>{props.empty}</p>
      ) : null}
      <ul aria-label={props.label} className={pageStyles.list}>
        {listed.map((note) => (
          <NoteRow key={note.noteID} note={note} marksOwnNotes={props.marksOwnNotes === true} />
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
    </>
  );
}

type ListedNote =
  | OutputOf<'notebook.list'>['notes'][number]
  | OutputOf<'notebook.find'>['notes'][number];

interface NotesPage {
  readonly notes: readonly ListedNote[];
  readonly next: string | number | null;

  // how far the search by meaning got, or whole for a list, which needs none
  readonly reach: 'whole' | 'words-only' | 'words-fallback' | 'partial';
}

function readNotes(
  nixie: NixieClient,
  read: NotesRead,
  after: string | number | null,
): Promise<NotesPage> {
  return match(read)
    .with({ operation: 'notebook.list' }, async (list) => {
      const page = await runRead(nixie, 'notebook.list', {
        ...list.input,
        ...(typeof after === 'string' ? { after } : {}),
      });

      return { ...page, reach: 'whole' as const };
    })
    .with({ operation: 'notebook.find' }, async (find) => {
      const page = await runRead(nixie, 'notebook.find', {
        ...find.input,
        ...(typeof after === 'number' ? { after } : {}),
      });

      return { notes: page.notes, next: page.next, reach: pickReach(page) };
    })
    .exhaustive();
}

function pickReach(page: OutputOf<'notebook.find'>): NotesPage['reach'] {
  if (page.searchedBy === 'words') {
    return page.isMeaningPartial ? 'words-fallback' : 'words-only';
  }

  return page.isMeaningPartial ? 'partial' : 'whole';
}

interface SearchReachProps {
  readonly reach: NotesPage['reach'];
}

function SearchReach(props: SearchReachProps): ReactNode {
  return match(props.reach)
    .with('whole', () => null)
    .with('words-only', () => <p className={pageStyles.muted}>This search went by words alone.</p>)
    .with('words-fallback', () => (
      <p className={pageStyles.muted}>
        Search by meaning isn't ready, so these notes match by their words alone.
      </p>
    ))
    .with('partial', () => (
      <p className={pageStyles.muted}>
        Search by meaning hasn't reached every note yet, so some match by their words alone.
      </p>
    ))
    .exhaustive();
}

interface NoteRowProps {
  readonly note: ListedNote;
  readonly marksOwnNotes: boolean;
}

function NoteRow(props: NoteRowProps): ReactNode {
  const note = props.note;
  const owners = useItemOwners();
  const passage = 'match' in note ? note.match : null;

  return (
    <li className={pageStyles.row}>
      <Link className={pageStyles.link} params={{ noteID: note.noteID }} to="/notebook/$noteID">
        {note.title}
      </Link>
      {passage === null ? null : <span>{passage}</span>}
      <span className={pageStyles.muted}>
        {[
          ...formatOwnerParts(note, owners),
          props.marksOwnNotes && note.isPrivate ? OWN_NOTES_LABEL : null,
          note.isRetired ? 'Retired' : null,
          note.tags.length === 0 ? null : `Tags: ${note.tags.join(', ')}`,
          note.linkedFromCount === 1
            ? '1 note links here'
            : `${String(note.linkedFromCount)} notes link here`,
        ]
          .filter((part) => part !== null)
          .join(' · ')}
        {' · edited '}
        <ShownTime atMs={note.editedAtMs} />
      </span>
    </li>
  );
}
