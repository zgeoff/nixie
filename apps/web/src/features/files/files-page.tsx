import type { OutputOf } from '@heynixie/contract';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import type { InfiniteData } from '@tanstack/react-query';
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
import { omitForgottenFiles } from './omit-forgotten-files.ts';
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
  const queryClient = useQueryClient();
  const kind = props.kind;

  // the last forget on this page, whose file has left the list
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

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

  // Takes the tiles away at once, whatever becomes of the next read of the list, which the live updates
  // start.
  const dropForgotten = async (
    file: OutputOf<'files.list'>['files'][number],
    takesAllMadeWith: boolean,
  ): Promise<void> => {
    const isReading = queryClient.isFetching({ queryKey: listKey }) > 0;

    // A read in flight may hold the list from before the forget, and puts back what it found when it
    // is cancelled, so it goes first.
    await queryClient.cancelQueries({ queryKey: listKey });

    queryClient.setQueriesData<InfiniteData<OutputOf<'files.list'>, number | null>>(
      { queryKey: listKey },
      (list) =>
        list && {
          ...list,
          pages: list.pages.map((part) => omitForgottenFiles(part, file, takesAllMadeWith)),
        },
    );

    // The cancelled read may have been the last one that the live updates owed the page.
    if (isReading) {
      await queryClient.invalidateQueries({ queryKey: listKey });
    }
  };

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
            onForgotten={(mayLeaveQuotes, takesAllMadeWith) => {
              setForgotten({ mayLeaveQuotes });
              void dropForgotten(file, takesAllMadeWith);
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
