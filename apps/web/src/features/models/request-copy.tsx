import type { OutputOf } from '@heynixie/contract';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import type { ModelRequestProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';

// Downloads the copy that nixie kept of one request, and draws nothing for a request with none. The
// bytes stay a blob, so the page never navigates to them.
export function RequestCopy(props: ModelRequestProps): ReactNode {
  const nixie = useNixieClient();
  const isKept = useIsKept(props);

  const download = useMutation({
    mutationFn: async () => {
      const opened = await nixie.client.openFile(props.requestID, { download: 'request-copies' });

      if (opened.kind === 'opened') {
        writeBlobDownload(opened.file, opened.file.name);
      }

      return opened.kind;
    },
  });

  if (!isKept) {
    return null;
  }

  const isGone = download.data === 'missing' || download.data === 'refused';

  return (
    <div className={css({ marginTop: '1' })}>
      <button
        className={pageStyles.button}
        disabled={download.isPending}
        onClick={() => {
          download.mutate();
        }}
        type="button"
      >
        Download the copy of this request
      </button>
      {isGone ? <p role="alert">nixie can't open this copy.</p> : null}
      {download.isError ? (
        <p role="alert">{describePressError('The copy did not download.', download.error)}</p>
      ) : null}
    </div>
  );
}

type KeptCopy = OutputOf<'models.read-copies'>[number];

// The most copies that one read answers.
const pageSize = 200;

// Every request on show shares one list, which reads on until it reaches the oldest of them.
function useIsKept(request: ModelRequestProps): boolean {
  const nixie = useNixieClient();

  const list = useInfiniteQuery({
    queryKey: [...buildOperationKey('models.read-copies'), { threadID: request.threadID }],
    queryFn: (page) =>
      runRead(nixie, 'models.read-copies', {
        threadID: request.threadID,
        ...(Number.isFinite(page.pageParam) ? { untilMs: page.pageParam } : {}),
      }),
    initialPageParam: Number.POSITIVE_INFINITY,
    getNextPageParam: (page: readonly KeptCopy[], _pages, untilMs) => {
      const oldestAtMs = page.at(-1)?.atMs;

      return page.length < pageSize || oldestAtMs === untilMs ? undefined : oldestAtMs;
    },
    refetchOnWindowFocus: false,
  });

  const copies = list.data?.pages.flat() ?? [];
  const isKept = copies.some((copy) => copy.requestID === request.requestID);
  const oldestAtMs = copies.at(-1)?.atMs ?? 0;

  // nixie keeps a copy just after its request, so a list older than the request holds no copy of it
  const isBehind = !isKept && list.hasNextPage && !list.isFetching && oldestAtMs >= request.atMs;
  const fetchNextPage = list.fetchNextPage;

  useEffect(() => {
    if (isBehind) {
      void fetchNextPage({ cancelRefetch: false });
    }
  }, [fetchNextPage, isBehind]);

  return isKept;
}
