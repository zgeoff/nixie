import type { OutputOf } from '@heynixie/contract';
import {
  Empty,
  List,
  LoadMore,
  Loading,
  Notice,
  Page,
  PageHeader,
  Pressable,
  SearchForm,
  SearchToolbar,
  SegmentedControl,
  Select,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { dropListedFile } from '../../system/files/omit-forgotten-files.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileTile } from './file-tile.tsx';
import type { FileKind } from './types.ts';
import { useFileMarks } from './use-file-marks.ts';

export interface FilesPageProps {
  readonly kind: FileKind | undefined;
  readonly onKind: (kind: FileKind | undefined) => void;
}

const pageSize = 30;
const firstPage: number | null = null;
const listKey = [...buildOperationKey('files.list'), 'pages'];

const grid = css({
  display: 'grid',
  gap: '4',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(16rem, 100%), 1fr))',
  listStyleType: 'none',
});

const sorter = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const views = [
  { label: 'List', value: 'list' },
  { label: 'Grid', value: 'grid' },
] as const;

export function FilesPage(props: FilesPageProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const kind = props.kind;
  const [words, setWords] = useState('');
  const [order, setOrder] = useState('newest');
  const query = words.trim().toLowerCase();
  const [view, setView] = useState<'list' | 'grid'>(() => (kind === 'image' ? 'grid' : 'list'));
  const [forgotten, setForgotten] = useState<true | null>(null);

  const listed = useInfiniteQuery({
    queryKey: [...listKey, kind ?? 'all'],
    ...buildSearchOptions(),
    queryFn: (context) =>
      runRead(nixie, 'files.list', {
        limit: pageSize,
        ...(kind === undefined ? {} : { kind }),
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (part) => part.next,
  });

  // Takes the tile away at once, whatever becomes of the next read of the list, which the live updates
  // start.
  const dropForgotten = async (file: OutputOf<'files.list'>['files'][number]): Promise<void> => {
    const isReading = queryClient.isFetching({ queryKey: listKey }) > 0;

    // A read in flight may hold the list from before the forget, and puts back what it found when it
    // is cancelled, so it goes first.
    await queryClient.cancelQueries({ queryKey: listKey });

    dropListedFile(queryClient, file.file);

    // The cancelled read may have been the last one that the live updates owed the page.
    if (isReading) {
      await queryClient.invalidateQueries({ queryKey: listKey });
    }
  };

  const pages = useKeptMatches(listed)?.pages.map((part) => part.files) ?? [];
  const files = pages.flat();
  const marks = useFileMarks(pages);

  const shown = new Set(
    files.filter(
      (file) =>
        formatFileName(file.name).toLowerCase().includes(query) ||
        file.mediaType.toLowerCase().includes(query),
    ),
  );

  const ordered = match(order)
    .with('largest', () => files.toSorted((left, right) => right.bytes - left.bytes))
    .with('name', () =>
      files.toSorted((left, right) =>
        sorter.compare(formatFileName(left.name), formatFileName(right.name)),
      ),
    )
    .otherwise(() => files);

  const browsing = query === '' && order === 'newest';
  const isListFailed = listed.isError && !listed.isFetchNextPageError;
  const isListed = listed.isSuccess && !listed.isPlaceholderData;

  const tiles = ordered.map((file) => (
    <FileTile
      file={file}
      gallery={view === 'grid'}
      matches={shown.has(file)}
      key={file.file}
      mark={marks.get(file.file) ?? null}
      onForgotten={() => {
        setForgotten(true);
        void dropForgotten(file);
      }}
    />
  ));

  return (
    <Page>
      <PageHeader
        actions={
          <SegmentedControl label="File layout" options={views} value={view} onChange={setView} />
        }
        title="Files"
      />
      <SearchToolbar
        isSticky
        search={
          <SearchForm
            onSubmit={() => {
              setWords(words.trim());
            }}
            label="Find a file"
            placeholder="Search names and file types"
            words={words}
            onSearch={setWords}
          />
        }
      >
        <Select
          label="Sort files"
          labelPlacement="hidden"
          value={order}
          onChange={(event) => {
            setOrder(event.target.value);
          }}
        >
          <option value="newest">Newest first</option>
          <option value="name">Name A–Z</option>
          <option value="largest">Largest first</option>
        </Select>
      </SearchToolbar>
      {kind === undefined ? null : (
        <Notice
          action={
            <Pressable
              label="Show all files"
              kind="plain"
              size="small"
              onClick={() => {
                props.onKind(undefined);
              }}
            />
          }
          tone="plain"
        >
          {kind === 'image' ? 'Image files only' : 'Other files only'}
        </Notice>
      )}
      {forgotten === null ? null : <AfterForgetLines />}
      {listed.isPending || (listed.isPlaceholderData && files.length === 0) ? (
        <Loading>Loading the files…</Loading>
      ) : null}
      {isListFailed ? (
        <ReadProblem read={listed} showsEarlier={listed.data === undefined && files.length > 0}>
          The files did not load.
        </ReadProblem>
      ) : null}
      {isListed && !listed.hasNextPage && files.length === 0 ? (
        <Empty>{describeEmpty(kind)}</Empty>
      ) : null}
      {isListed && files.length > 0 && shown.size === 0 ? (
        <Empty isSearch>
          {listed.hasNextPage
            ? 'No matches in the files loaded so far.'
            : 'No files match your search.'}
        </Empty>
      ) : null}
      {view === 'grid' ? (
        <ul aria-label="Files" className={grid}>
          {tiles}
        </ul>
      ) : (
        <List aria-label="Files" density="compact">
          {tiles}
        </List>
      )}
      {listed.hasNextPage ? (
        <>
          {browsing ? null : <p>Search and sort cover the {files.length} files loaded so far.</p>}
          <LoadMore
            failure={
              listed.isFetchNextPageError
                ? `The older files did not load. ${describeRequestError(listed.error)}`
                : undefined
            }
            isLoading={listed.isFetching}
            key={`${kind ?? 'all'}-${browsing ? 'scroll' : 'manual'}`}
            label="Show older files"
            loadsOnScroll={browsing}
            onLoad={() => {
              void listed.fetchNextPage();
            }}
          />
        </>
      ) : null}
    </Page>
  );
}

function describeEmpty(kind: FileKind | undefined): string {
  return match(kind)
    .with(
      undefined,
      () =>
        'No files yet. Files appear here when nixie runs code that writes them, copies one off the computer or saves an attachment.',
    )
    .with('image', () => 'No images match.')
    .with('other', () => 'No other files match.')
    .exhaustive();
}
