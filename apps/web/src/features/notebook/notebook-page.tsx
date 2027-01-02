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
import { SearchForm } from '../../system/design/search-field/search-form.tsx';
import { SearchToolbar } from '../../system/design/search-field/search-toolbar.tsx';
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
import { NoteTagFilter } from './note-tag-filter.tsx';
import { NoteTags } from './note-tags.tsx';
import { parseNoteTags } from './parse-note-tags.ts';
import type { NotebookSearch } from './types.ts';

export interface NotebookPageProps {
  readonly search: NotebookSearch;
  readonly onSearch: (search: NotebookSearch, isTyping?: boolean) => void;
}

const firstPage: string | number | null = null;

// The notes nixie keeps: the best match first when you look for words, or else the newest edit.
export function NotebookPage(props: NotebookPageProps): ReactNode {
  const search = props.search;
  const read = buildNotesRead(search);
  const isSearching = search.query !== undefined || search.tags !== undefined;
  const problem = findNoteSearchProblem(search.query ?? '', parseNoteTags(search.tags ?? ''));
  const nixie = useNixieClient();

  const notes = useInfiniteQuery({
    queryKey: [...buildOperationKey(read.operation), read.input],
    ...buildSearchOptions(search.whose, search.retired, search.tags, search.self),
    enabled: problem === null,
    queryFn: (context) => readNotes(nixie, read, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.next,
  });

  const pages = notes.data?.pages ?? [];

  const listed = pages
    .flatMap((page) => page.notes)
    .filter((note) => search.self !== true || note.isPrivate);

  const tags = [...new Set(listed.flatMap((note) => note.tags))].toSorted();
  const more = notes.hasNextPage && search.self === true && read.operation === 'notebook.find';
  const empty = isSearching ? 'No note matches.' : 'No notes to show.';
  const suffix = more ? ' shown' : '';

  const count = notes.isSuccess
    ? `${String(listed.length)}${notes.hasNextPage && !more ? '+' : suffix}`
    : null;

  return (
    <main className={pageStyles.page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading}>Notebook</h1>
        <Link className={pageStyles.sectionLink} to="/notebook/check">
          Broken links
        </Link>
      </div>
      <NotebookSearchForm {...props} suggestions={tags} />
      {problem === null ? (
        <>
          <ListHeading title="Notes" detail={count} />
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
              {more ? 'No notes to self on these pages.' : empty}
            </p>
          ) : null}
          <ul aria-busy={notes.isPlaceholderData} aria-label="Notes" className={pageStyles.list}>
            {listed.map((note) => (
              <NoteRow key={note.noteID} note={note} search={search} />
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
      ) : null}
    </main>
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

interface NoteScope {
  readonly retired?: boolean;
  readonly self?: boolean | undefined;
  readonly whose?: string | undefined;
}

interface NotebookSearchFormProps extends NotebookPageProps {
  readonly suggestions: readonly string[];
}

function NotebookSearchForm(props: NotebookSearchFormProps): ReactNode {
  const search = props.search;
  const [query, setQuery] = useState(search.query ?? '');
  const [draft, setDraft] = useState('');
  const form = useRef<HTMLDivElement>(null);
  const selected = parseNoteTags(search.tags ?? '');
  const tags = [...selected, draft].filter((tag) => tag.trim() !== '').join(', ');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const problem = findNoteSearchProblem(query.trim(), parseNoteTags(tags));
  const retired = search.retired === true;

  useEffect(() => {
    setQuery((words) => (words.trim() === (search.query ?? '') ? words : (search.query ?? '')));
    setDraft('');

    return () => {
      clearTimeout(timer.current);
    };
  }, [search.query, search.tags, search.retired, search.whose, search.self]);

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
        ...(scope.self === true ? { self: true } : {}),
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
    <div ref={form} className={pageStyles.stack}>
      <SearchToolbar
        search={
          <SearchForm
            formLabel="Search notes"
            label="Words"
            submitLabel="Search"
            onSubmit={() => {
              submit(query, tags, search);
            }}
            onSearch={(words) => {
              setQuery(words);
              schedule(words, tags);
            }}
            placeholder="Search notes"
            words={query}
          />
        }
      >
        <NoteTagFilter
          suggestions={props.suggestions}
          selected={selected}
          draft={draft}
          onDraft={(value) => {
            clearTimeout(timer.current);
            setDraft(value);
          }}
          onChange={(next) => {
            submit(query, next.join(', '), search);
          }}
        />
        <WhoseFilter
          whose={search.whose}
          onChange={(whose) => {
            submit(query, tags, { retired, whose, self: search.self });
          }}
        />
        <label className={pageStyles.check}>
          <TickBox
            isTicked={search.self === true}
            label="Notes to self"
            onTick={(self) => {
              submit(query, tags, { ...search, self });
            }}
          />
          Notes to self
        </label>
        <label className={pageStyles.check}>
          <TickBox
            isTicked={retired}
            label="Show retired"
            onTick={(next) => {
              submit(query, tags, { ...search, retired: next });
            }}
          />
          Show retired
        </label>
        {selected.length > 0 || retired || search.self === true || search.whose !== undefined ? (
          <Pressable
            kind="plain"
            size="small"
            label="Reset filters"
            onClick={() => {
              form.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
              setQuery('');
              setDraft('');
              submit('', '', {});
            }}
          />
        ) : null}
      </SearchToolbar>
      {problem === null ? null : <p role="alert">{problem}</p>}
    </div>
  );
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
  readonly search: NotebookSearch;
}

function NoteRow(props: NoteRowProps): ReactNode {
  const note = props.note;
  const owners = useItemOwners();
  const passage = 'match' in note ? note.match : null;

  return (
    <li className={pageStyles.row}>
      <Link
        className={focusRingStyles}
        params={{ noteID: note.noteID }}
        to="/notebook/$noteID"
        search={props.search}
      >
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
      <div
        className={css({
          display: 'flex',
          flexWrap: 'wrap',
          gap: '2',
          alignItems: 'center',
          textStyle: 'note',
          color: 'text.muted',
        })}
      >
        {note.isPrivate ? <strong>{OWN_NOTES_LABEL}</strong> : null}
        {note.isRetired ? <span>Retired</span> : null}
        {note.isChecklist ? <span>Checklist</span> : null}
        {formatOwnerParts(note, owners).map((part) => (
          <span key={part}>{part}</span>
        ))}
        {note.linkedFromCount > 0 ? (
          <span>
            {note.linkedFromCount === 1
              ? '1 note links here'
              : `${note.linkedFromCount} notes link here`}
          </span>
        ) : null}
        <span>
          Edited <ShownTime atMs={note.editedAtMs} />
        </span>
      </div>
      <NoteTags tags={note.tags} />
    </li>
  );
}
