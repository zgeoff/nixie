import type { OutputOf } from '@heynixie/contract';
import {
  Badge,
  Empty,
  List,
  LoadMore,
  Loading,
  Notice,
  Page,
  PageHeader,
  Row,
  SearchForm,
  SearchToolbar,
  Section,
  Stack,
  TickRow,
  errorWordsStyles,
} from '@heynixie/design-system';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { PressLink } from '../../system/links/press-link.ts';
import { formatOwnerParts } from '../../system/owners/format-owner-parts.ts';
import { useItemOwners } from '../../system/owners/use-item-owners.ts';
import { WhoseFilter } from '../../system/owners/whose-filter.tsx';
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
  const isSelf = search.self === true;

  const notes = useInfiniteQuery({
    queryKey: [...buildOperationKey(read.operation), read.input, isSelf],
    enabled: problem === null,
    queryFn: (context) => readNotes(nixie, read, isSelf, context.pageParam),
    initialPageParam: firstPage,
    getNextPageParam: (last) => last.next,
    ...buildSearchOptions(),
  });

  const matches = useKeptMatches(notes);
  const pages = matches?.pages ?? [];
  const listed = pages.flatMap((page) => page.notes);
  const tags = [...new Set(listed.flatMap((note) => note.tags))].toSorted();
  const more = notes.hasNextPage && isSelf && read.operation === 'notebook.find';
  const empty = isSearching ? 'No note matches.' : 'No notes to show.';
  const suffix = more ? ' shown' : '';

  const count = notes.isSuccess
    ? `${String(listed.length)}${notes.hasNextPage && !more ? '+' : suffix}`
    : null;

  return (
    <Page>
      <PageHeader
        actions={<PressLink kind="plain" label="Broken links" size="medium" to="/notebook/check" />}
        title="Notebook"
      />
      <NotebookSearchForm {...props} suggestions={tags} />
      {problem === null ? (
        <Section detail={count} title="Notes">
          {notes.isPending || (notes.isPlaceholderData && listed.length === 0) ? (
            <Loading>Loading notes…</Loading>
          ) : null}
          {notes.isFetchNextPageError ? null : (
            <ReadProblem read={notes} showsEarlier={notes.data === undefined && listed.length > 0}>
              The notes did not load.
            </ReadProblem>
          )}
          <SearchReach reach={notes.data?.pages[0]?.reach ?? 'whole'} />
          {notes.data !== undefined && !notes.isPlaceholderData && listed.length === 0 ? (
            <Empty isSearch>{more ? 'No notes to self on these pages.' : empty}</Empty>
          ) : null}
          <List aria-busy={notes.isPlaceholderData} aria-label="Notes">
            {listed.map((note) => (
              <NoteRow key={note.noteID} note={note} search={search} />
            ))}
          </List>
          {notes.hasNextPage ? (
            <LoadMore
              failure={
                notes.isFetchNextPageError
                  ? `The next notes did not load. ${describeRequestError(notes.error)}`
                  : undefined
              }
              isLoading={notes.isFetching}
              label="Load more"
              onLoad={() => {
                void notes.fetchNextPage();
              }}
            />
          ) : null}
        </Section>
      ) : null}
    </Page>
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
  isSelf: boolean,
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

      return {
        // a search can't ask for notes to self alone
        notes: page.notes.filter((note) => !isSelf || note.isPrivate),
        next: page.next,
        reach: pickReach(page),
      };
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
  const selected = parseNoteTags(search.tags ?? '');
  const tags = [...selected, draft].filter((tag) => tag.trim() !== '').join(', ');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const problem = findNoteSearchProblem(query.trim(), parseNoteTags(tags));
  const retired = search.retired === true;

  const isFiltered =
    selected.length > 0 || retired || search.self === true || search.whose !== undefined;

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
    <>
      <SearchToolbar
        isSticky
        onClear={
          isFiltered
            ? () => {
                setQuery('');
                setDraft('');
                submit('', '', {});
              }
            : undefined
        }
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
        <TickRow
          isTicked={search.self === true}
          label="Notes to self"
          onTick={(self) => {
            submit(query, tags, { ...search, self });
          }}
        />
        <TickRow
          isTicked={retired}
          label="Show retired"
          onTick={(next) => {
            submit(query, tags, { ...search, retired: next });
          }}
        />
      </SearchToolbar>
      {problem === null ? null : (
        <p className={errorWordsStyles} role="alert">
          {problem}
        </p>
      )}
    </>
  );
}

interface SearchReachProps {
  readonly reach: NotesPage['reach'];
}

function SearchReach(props: SearchReachProps): ReactNode {
  return match(props.reach)
    .with('whole', () => null)
    .with('words-only', () => <Notice tone="plain">This search went by words alone.</Notice>)
    .with('words-fallback', () => (
      <Notice tone="yellow">
        Search by meaning isn't ready, so these notes match by their words alone.
      </Notice>
    ))
    .with('partial', () => (
      <Notice tone="yellow">
        Search by meaning hasn't reached every note yet, so some match by their words alone.
      </Notice>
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

  const facts = [
    note.isChecklist ? 'Checklist' : null,
    ...formatOwnerParts(note, owners),
    note.linkedFromCount === 1 ? '1 note links here' : null,
    note.linkedFromCount > 1 ? `${String(note.linkedFromCount)} notes link here` : null,
  ].filter((part) => part !== null);

  return (
    <Row
      facts={
        <Stack gap="tight">
          {passage === null ? null : <p>{passage}</p>}
          <p>
            {facts.map((fact) => `${fact} · `)}
            Edited <ShownTime atMs={note.editedAtMs} />
          </p>
          <NoteTags tags={note.tags} />
        </Stack>
      }
      linkArea="row"
      mark={
        <>
          {note.isPrivate ? <Badge tone="plain">{OWN_NOTES_LABEL}</Badge> : null}
          {note.isRetired ? <Badge tone="plain">Retired</Badge> : null}
        </>
      }
      title={
        <Link params={{ noteID: note.noteID }} search={props.search} to="/notebook/$noteID">
          {note.title}
        </Link>
      }
    />
  );
}
