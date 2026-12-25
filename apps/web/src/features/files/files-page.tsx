import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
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

const page = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '4',
  marginInline: 'auto',
  maxWidth: '5xl',
  minWidth: '0',
  overflowWrap: 'anywhere',
  padding: '4',
});

const grid = css({
  display: 'grid',
  gap: '3',
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(14rem, 100%), 1fr))',
  listStyleType: 'none',
});

// The files that nixie's features saved, the last saved first, or only the images or the rest.
export function FilesPage(props: FilesPageProps): ReactNode {
  const nixie = useNixieClient();
  const kind = props.kind;

  // the last forget on this page, whose file has left the list
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('files.list'), 'pages', kind ?? 'all'],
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

  const pages = listed.data?.pages.map((part) => part.files) ?? [];
  const files = pages.flat();
  const marks = useFileMarks(pages);
  const isListFailed = listed.isError && !listed.isFetchNextPageError;

  return (
    <main className={page}>
      <h1 className={pageStyles.heading}>Files</h1>
      <FileFilter kind={kind} onKind={props.onKind} />
      {forgotten?.mayLeaveQuotes === true ? (
        <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p>
      ) : null}
      {forgotten === null ? null : <AfterForgetLines />}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the files…</p> : null}
      {isListFailed ? (
        <p role="alert">
          The files did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && !listed.hasNextPage && files.length === 0 ? (
        <p className={pageStyles.muted}>{describeEmpty(kind)}</p>
      ) : null}
      <ul aria-label="Files" className={grid}>
        {files.map((file) => (
          <FileTile
            file={file}
            key={file.file}
            mark={marks.get(file.file) ?? null}
            onForgotten={(mayLeaveQuotes) => {
              setForgotten({ mayLeaveQuotes });
            }}
          />
        ))}
      </ul>
      {listed.hasNextPage ? (
        <OlderFiles
          error={listed.isFetchNextPageError ? listed.error : null}
          isReading={listed.isFetching}
          key={`${kind ?? 'all'}-${String(pages.length)}`}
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
