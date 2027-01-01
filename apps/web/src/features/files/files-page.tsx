import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SearchField } from '../../system/design/search-field/search-field.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { dropListedFile } from '../../system/files/omit-forgotten-files.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatFileName } from '../../system/subjects/format-file-name.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileFilter } from './file-filter.tsx';
import { FileTile } from './file-tile.tsx';
import { OlderFiles } from './older-files.tsx';
import type { FileKind } from './types.ts';
import { useFileMarks } from './use-file-marks.ts';

export interface FilesPageProps {
  readonly kind: FileKind | undefined;
  readonly onKind: (kind: FileKind | undefined) => void;
}

const pageSize = 30;
const firstPage: number | null = null;
const listKey = [...buildOperationKey('files.list'), 'pages'];

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '5xl',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: { base: '4', md: '6' },
  width: 'full',
});

const grid = css({
  display: 'grid',
  gap: '4',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(16rem, 100%), 1fr))',
  listStyleType: 'none',
});

const sorter = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const filters = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '3',
  '& > div:first-child': { flex: '1 1 16rem', minWidth: '0' },
  '& select': { minHeight: '44px', maxWidth: 'full', fontSize: 'sm' },
});

export function FilesPage(props: FilesPageProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const kind = props.kind;
  const [words, setWords] = useState('');
  const [order, setOrder] = useState('newest');
  const query = words.trim().toLowerCase();
  const [forgottenOrigins, setForgottenOrigins] = useState<ReadonlySet<string>>(new Set());
  const [forgotten, setForgotten] = useState<true | null>(null);

  const listed = useInfiniteQuery({
    queryKey: [...listKey, kind ?? 'all'],
    queryFn: (context) =>
      runRead(nixie, 'files.list', {
        limit: pageSize,
        ...(kind === undefined ? {} : { kind }),
        ...(context.pageParam === null ? {} : { after: context.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (part) => part.next,
  });

  const fetchNextPage = listed.fetchNextPage;

  const loadOlder = useCallback(() => {
    void fetchNextPage();
  }, [fetchNextPage]);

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

  const pages = listed.data?.pages.map((part) => part.files) ?? [];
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

  return (
    <main className={page}>
      <h1 className={pageStyles.heading}>Files</h1>
      <div className={filters}>
        <SearchField
          label="Find a file"
          placeholder="Search names and file types"
          words={words}
          onSearch={setWords}
        />
        <FileFilter kind={kind} onKind={props.onKind} />
        <select
          aria-label="Sort files"
          value={order}
          onChange={(event) => {
            setOrder(event.target.value);
          }}
        >
          <option value="newest">Newest first</option>
          <option value="name">Name A–Z</option>
          <option value="largest">Largest first</option>
        </select>
      </div>
      {listed.hasNextPage ? (
        <p className={pageStyles.muted}>
          Search and sort cover the {files.length} files loaded so far. Show older files to include
          more.
        </p>
      ) : null}

      {forgotten === null ? null : <AfterForgetLines />}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the files…</p> : null}
      {isListFailed ? (
        <p role="alert">
          The files did not load. {describeRequestError(listed.error)}{' '}
          <Pressable
            label="Load them again"
            kind="plain"
            size="small"
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          />
        </p>
      ) : null}
      {listed.isSuccess && !listed.hasNextPage && files.length === 0 ? (
        <p className={pageStyles.muted}>{describeEmpty(kind)}</p>
      ) : null}
      {query !== '' && listed.isSuccess && files.length > 0 && shown.size === 0 ? (
        <p role="status" className={pageStyles.muted}>
          {listed.hasNextPage
            ? 'No matches in the files loaded so far.'
            : 'No files match your search.'}
        </p>
      ) : null}
      <ul aria-label="Files" className={kind === 'image' ? grid : pageStyles.list}>
        {ordered.map((file) => (
          <FileTile
            file={file}
            gallery={kind === 'image'}
            matches={shown.has(file)}
            key={file.file}
            isOriginForgotten={file.madeWith !== null && forgottenOrigins.has(file.madeWith.id)}
            onOriginForgotten={(id) => {
              setForgottenOrigins((previous) => new Set(previous).add(id));
              setForgotten(true);
            }}
            mark={marks.get(file.file) ?? null}
            onForgotten={() => {
              setForgotten(true);
              void dropForgotten(file);
            }}
          />
        ))}
      </ul>
      {listed.hasNextPage ? (
        <OlderFiles
          error={listed.isFetchNextPageError ? listed.error : null}
          isReading={listed.isFetching}
          autoLoad={browsing}
          key={`${kind ?? 'all'}-${String(pages.length)}-${browsing ? 'scroll' : 'manual'}`}
          onLoad={loadOlder}
        />
      ) : null}
    </main>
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
