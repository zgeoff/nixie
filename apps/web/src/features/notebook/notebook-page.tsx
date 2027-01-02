import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { runRead } from '../../system/act/run-read.ts';
import { focusRingStyles } from '../../system/design/focus-ring/focus-ring-styles.ts';
import { ListHeading } from '../../system/design/list-heading/list-heading.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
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
  readonly onSearch: (search: NotebookSearch, isTyping?: boolean) => void;
}

// The notes nixie keeps: the best match first when you look for words, or else the newest edit.
export function NotebookPage(props: NotebookPageProps): ReactNode {
  const search = props.search;
  const read = buildNotesRead(search);
  const isSearching = search.query !== undefined || search.tags !== undefined;
  const problem = findNoteSearchProblem(search.query ?? '', parseNoteTags(search.tags ?? ''));

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Notebook</h1>
        <Link className={pageStyles.sectionLink} to="/notebook/check">
          Broken links
        </Link>
      </div>
      <NotebookSearchForm {...props} />
      {problem === null ? (
        <NotesResults
          key={JSON.stringify([search.whose, search.tags, search.retired])}
          empty={isSearching ? 'No note matches.' : 'No notes to show.'}
          label="Notes"
          read={
            read.operation === 'notebook.list' && !isSearching
              ? { ...read, input: { ...read.input, isPrivate: false } }
              : read
          }
          marksOwnNotes={isSearching}
        />
      ) : null}
      {problem === null && read.operation === 'notebook.list' && !isSearching ? (
        <section aria-label={OWN_NOTES_LABEL} className={pageStyles.stack}>
          <NotesResults
            empty={
              search.whose === undefined
                ? 'The assistant has no notes of its own.'
                : 'No notes to show.'
            }
            label={OWN_NOTES_LABEL}
            key={JSON.stringify([search.whose, search.retired])}
            read={{ ...read, input: { ...read.input, isPrivate: true } }}
          />
        </section>
      ) : null}
    </main>
  );
}

const filters = css({
  display: 'flex',
  flexWrap: 'wrap',
  gap: '3',
  alignItems: 'center',
  '& > label': {
    minHeight: '44px',
    minWidth: '0',
    maxWidth: 'full',
    cursor: 'pointer',
    gap: '3',
    textStyle: 'noteStrong',
  },
  '& select': { minHeight: '44px', minWidth: '0' },
});

interface NoteScope {
  readonly retired?: boolean;
  readonly whose?: string | undefined;
}

function NotebookSearchForm(props: NotebookPageProps): ReactNode {
  const search = props.search;
  const [query, setQuery] = useState(search.query ?? '');
  const [tags, setTags] = useState(search.tags ?? '');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const problem = findNoteSearchProblem(query.trim(), parseNoteTags(tags));
  const retired = search.retired === true;

  useEffect(() => {
    setQuery((words) => (words.trim() === (search.query ?? '') ? words : (search.query ?? '')));
    setTags((labels) => (labels.trim() === (search.tags ?? '') ? labels : (search.tags ?? '')));

    return () => {
      clearTimeout(timer.current);
    };
  }, [search.query, search.tags, search.retired, search.whose]);

  const submit = (words: string, labels: string, scope: NoteScope, isTyping = false) => {
    clearTimeout(timer.current);

    if (findNoteSearchProblem(words.trim(), parseNoteTags(labels)) !== null) {
      return;
    }

    props.onSearch(
      {
        ...(words.trim() === '' ? {} : { query: words.trim() }),
        ...(labels.trim() === '' ? {} : { tags: labels.trim() }),
        ...(scope.retired === true ? { retired: true } : {}),
        ...(scope.whose === undefined ? {} : { whose: scope.whose }),
      },
      isTyping,
    );
  };

  const schedule = (words: string, labels: string) => {
    clearTimeout(timer.current);

    timer.current = setTimeout(() => {
      submit(words, labels, search, true);
    }, 200);
  };

  return (
    <form
      aria-label="Search notes"
      className={css({ display: 'grid', gap: '2', gridTemplateColumns: 'minmax(0,1fr)' })}
      onSubmit={(event) => {
        event.preventDefault();

        submit(query, tags, search);
      }}
      role="search"
    >
      <div
        className={css({
          display: 'grid',
          gap: '3',
          gridTemplateColumns: 'minmax(0,1fr) auto',
          alignItems: 'center',
        })}
      >
        <SearchField
          label="Words"
          onSearch={(words) => {
            setQuery(words);
            schedule(words, tags);
          }}
          placeholder="Search notes"
          words={query}
        />
        <Pressable kind="sky" label="Search" size="medium" type="submit" />
      </div>
      <div className={filters}>
        <input
          aria-label="Tags"
          className={css({
            flex: '1 1 13rem',
            minWidth: '0',
            maxWidth: 'full',
            paddingInline: '4',
            minHeight: '44px',
            borderRadius: 'round',
            borderWidth: '1px',
            borderColor: 'border.slip',
            backgroundColor: 'canvas',
            fontSize: 'md',
          })}
          onChange={(event) => {
            setTags(event.target.value);
            schedule(query, event.target.value);
          }}
          placeholder="Tags, split by commas"
          value={tags}
        />
        <WhoseFilter
          whose={search.whose}
          onChange={(whose) => {
            submit(query, tags, { retired, whose });
          }}
        />
        <label className={pageStyles.check}>
          <TickBox
            isTicked={retired}
            label="Show retired"
            onTick={(next) => {
              submit(query, tags, { retired: next, whose: search.whose });
            }}
          />
          Show retired
        </label>
        {query !== '' ||
        tags !== '' ||
        retired ||
        search.whose !== undefined ||
        search.query !== undefined ||
        search.tags !== undefined ? (
          <Pressable
            kind="plain"
            size="small"
            label="Reset filters"
            onClick={(event) => {
              event.currentTarget.form
                ?.querySelector<HTMLInputElement>('input[type="search"]')
                ?.focus();

              setQuery('');
              setTags('');
              submit('', '', {});
            }}
          />
        ) : null}
      </div>
      {problem === null ? null : <p role="alert">{problem}</p>}
    </form>
  );
}

interface NotesResultsProps {
  readonly read: NotesRead;
  readonly empty: string;
  readonly label: string;
  readonly marksOwnNotes?: boolean;
}

const firstPage: string | number | null = null;

function NotesResults(props: NotesResultsProps): ReactNode {
  const nixie = useNixieClient();
  const read = props.read;

  const notes = useInfiniteQuery({
    queryKey: [...buildOperationKey(read.operation), read.input],
    ...buildSearchOptions(),
    queryFn: (context) => readNotes(nixie, read, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.next,
  });

  const pages = notes.data?.pages ?? [];
  const listed = pages.flatMap((page) => page.notes);
  const count = notes.isSuccess ? `${String(listed.length)}${notes.hasNextPage ? '+' : ''}` : null;

  return (
    <>
      <ListHeading title={props.label} detail={count} />
      {notes.isPending ? <p className={pageStyles.muted}>Loading notes…</p> : null}
      {notes.isError ? (
        <p role="alert">
          The notes did not load. {describeRequestError(notes.error)}{' '}
          <Pressable
            kind="plain"
            label="Load them again"
            onClick={() => {
              void (notes.isFetchNextPageError ? notes.fetchNextPage() : notes.refetch());
            }}
            size="small"
          />
        </p>
      ) : null}
      <SearchReach reach={pages[0]?.reach ?? 'whole'} />
      {notes.isSuccess && !notes.isPlaceholderData && listed.length === 0 ? (
        <p role="status" className={pageStyles.muted}>
          {props.empty}
        </p>
      ) : null}
      <ul aria-busy={notes.isPlaceholderData} aria-label={props.label} className={pageStyles.list}>
        {listed.map((note) => (
          <NoteRow key={note.noteID} note={note} marksOwnNotes={props.marksOwnNotes === true} />
        ))}
      </ul>
      {notes.hasNextPage ? (
        <Pressable
          disabled={notes.isFetchingNextPage || notes.isPlaceholderData}
          kind="plain"
          label={notes.isFetchingNextPage ? 'Loading…' : 'Load more'}
          onClick={() => {
            void notes.fetchNextPage();
          }}
          size="medium"
        />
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
      <Link className={focusRingStyles} params={{ noteID: note.noteID }} to="/notebook/$noteID">
        <span
          className={css({
            display: 'flex',
            alignItems: 'center',
            minHeight: '44px',
            textStyle: 'panelTitle',
            _phone: { textStyle: 'menuPlace' },
            color: 'text',
            _hover: { textDecoration: 'underline' },
          })}
        >
          {note.title}
        </span>
      </Link>
      {passage === null ? null : <span>{passage}</span>}
      <span className={pageStyles.muted}>
        {[
          ...formatOwnerParts(note, owners),
          props.marksOwnNotes && note.isPrivate ? OWN_NOTES_LABEL : null,
          note.isRetired ? 'Retired' : null,
          note.isChecklist ? 'Checklist' : null,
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
