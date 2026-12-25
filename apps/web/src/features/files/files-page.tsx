import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { FileRow } from './file-row.tsx';
import { useFileMarks } from './use-file-marks.ts';

const pageSize = 30;
const firstPage: number | null = null;

// Every file nixie keeps, the last saved first.
export function FilesPage(): ReactNode {
  const nixie = useNixieClient();

  // the last forget on this page, whose file has left the list
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('files.list'), 'pages'],
    queryFn: (page) =>
      runRead(nixie, 'files.list', {
        limit: pageSize,
        ...(page.pageParam === null ? {} : { after: page.pageParam }),
      }),
    initialPageParam: firstPage,
    getNextPageParam: (page) => page.next,
  });

  const pages = listed.data?.pages.map((page) => page.files) ?? [];
  const files = pages.flat();
  const marks = useFileMarks(pages);

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Files</h1>
      {forgotten?.mayLeaveQuotes === true ? (
        <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p>
      ) : null}
      {forgotten === null ? null : <AfterForgetLines />}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the files…</p> : null}
      {listed.isError ? (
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
      {listed.isSuccess && files.length === 0 ? (
        <p className={pageStyles.muted}>nixie keeps no files.</p>
      ) : null}
      <ul aria-label="Files" className={pageStyles.list}>
        {files.map((file) => (
          <FileRow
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
        <button
          className={pageStyles.button}
          disabled={listed.isFetchingNextPage}
          onClick={() => {
            void listed.fetchNextPage();
          }}
          type="button"
        >
          Show older files
        </button>
      ) : null}
    </main>
  );
}
