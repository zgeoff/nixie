import { Empty, List, LoadMore, Loading, Row } from '@heynixie/design-system';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { nameImage } from './name-image.ts';
import type { ImagesSearch } from './types.ts';

interface EditListProps {
  readonly imageID: string;
  readonly search: ImagesSearch;
}

const firstPage: string | null = null;

// The images that were made from this one.
export function EditList(props: EditListProps): ReactNode {
  const nixie = useNixieClient();
  const imageID = props.imageID;

  const edits = useInfiniteQuery({
    gcTime: 0,
    meta: { hidesOldOnFailure: true },
    queryKey: [...buildOperationKey('images.list'), 'pages', 'edits', imageID],
    queryFn: (context) =>
      runRead(
        nixie,
        'images.list',
        {
          isForgotten: false,
          fromImageID: imageID,
          limit: 12,
          ...(context.pageParam === null ? {} : { after: context.pageParam }),
        },
        { signal: context.signal },
      ),
    initialPageParam: firstPage,
    getNextPageParam: (part) => part.next,
  });

  const problem = edits.isFetchNextPageError ? null : (
    <ReadProblem read={edits}>The edits did not load.</ReadProblem>
  );

  if (edits.data === undefined) {
    return edits.isError ? problem : <Loading>Looking for edits…</Loading>;
  }

  const rows = edits.data.pages.flatMap((part) => part.images);

  return (
    <>
      {problem}
      {rows.length === 0 && !edits.hasNextPage && !edits.isError ? (
        <Empty>No saved edits of this image.</Empty>
      ) : null}
      <List aria-label="Edits" density="compact">
        {rows.map((row) => (
          <Row
            facts={<ShownTime atMs={row.madeAtMs} />}
            key={row.imageID}
            title={
              <Link search={{ ...props.search, image: row.imageID }} to="/images">
                {nameImage(row)}
              </Link>
            }
          />
        ))}
      </List>
      {edits.hasNextPage ? (
        <LoadMore
          failure={
            edits.isFetchNextPageError
              ? `The edits did not load. ${describeRequestError(edits.error)}`
              : undefined
          }
          isLoading={edits.isFetching}
          label="Load more edits"
          onLoad={() => {
            void edits.fetchNextPage();
          }}
        />
      ) : null}
    </>
  );
}
