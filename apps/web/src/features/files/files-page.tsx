import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileFilter } from './file-filter.tsx';
import { FileTile } from './file-tile.tsx';
import { OlderFiles } from './older-files.tsx';
import { readFilesPage } from './read-files-page.ts';
import type { FileKind } from './types.ts';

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

// Every file nixie keeps, the last saved first, or only the images or the rest.
export function FilesPage(props: FilesPageProps): ReactNode {
  const nixie = useNixieClient();
  const modules = useWebModules();
  const [mayLeaveQuotes, setMayLeaveQuotes] = useState(false);
  const kind = props.kind;

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('files.list'), 'pages', kind ?? 'all'],
    queryFn: (context) =>
      readFilesPage(nixie, modules, {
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

  const parts = listed.data?.pages ?? [];
  const isListFailed = listed.isError && !listed.isFetchNextPageError;

  return (
    <main className={page}>
      <h1 className={pageStyles.heading}>Files</h1>
      <FileFilter kind={kind} onKind={props.onKind} />
      {mayLeaveQuotes ? <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p> : null}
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
      {listed.isSuccess && !listed.hasNextPage && parts.every((part) => part.files.length === 0) ? (
        <p className={pageStyles.muted}>{describeEmpty(kind)}</p>
      ) : null}
      <ul aria-label="Files" className={grid}>
        {parts.flatMap((part) =>
          part.files.map((file) => (
            <FileTile
              file={file}
              isSent={part.sent.has(file.file)}
              key={file.file}
              onForgotten={setMayLeaveQuotes}
            />
          )),
        )}
      </ul>
      {listed.hasNextPage ? (
        <OlderFiles
          error={listed.isFetchNextPageError ? listed.error : null}
          isReading={listed.isFetching}
          key={`${kind ?? 'all'}-${String(parts.length)}`}
          onLoad={loadOlder}
        />
      ) : null}
    </main>
  );
}

function describeEmpty(kind: FileKind | undefined): string {
  return match(kind)
    .with(undefined, () => 'nixie keeps no files.')
    .with('image', () => 'No images here.')
    .with('other', () => 'No other files here.')
    .exhaustive();
}
