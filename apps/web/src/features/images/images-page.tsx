import { useInfiniteQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useCallback, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ImageDialog } from './image-dialog.tsx';
import { ImageTile } from './image-tile.tsx';
import { ImagesSettingsPart } from './images-settings-part.tsx';
import { OlderImages } from './older-images.tsx';
import type { ImagesSearch } from './types.ts';

export interface ImagesPageProps {
  readonly search: ImagesSearch;
  readonly onSearch: (search: ImagesSearch) => void;
}

const pageSize = 30;
const firstPage: string | null = null;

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

// The pinned images, the newest first, or every image.
export function ImagesPage(props: ImagesPageProps): ReactNode {
  const nixie = useNixieClient();
  const [mayLeaveQuotes, setMayLeaveQuotes] = useState(false);
  const isAll = props.search.all === true;
  const openID = props.search.image;
  const closed: ImagesSearch = isAll ? { all: true } : {};

  const listed = useInfiniteQuery({
    queryKey: [...buildOperationKey('images.list'), 'pages', isAll],
    queryFn: (context) =>
      runRead(nixie, 'images.list', {
        isForgotten: false,
        limit: pageSize,
        ...(isAll ? {} : { isPinned: true }),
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
  const images = parts.flatMap((part) => part.images);
  const isListFailed = listed.isError && !listed.isFetchNextPageError;

  return (
    <main className={page}>
      <h1 className={pageStyles.heading}>Images</h1>
      <label className={pageStyles.check}>
        <input
          checked={isAll}
          onChange={(event) => {
            const next: ImagesSearch = event.target.checked ? { all: true } : {};

            props.onSearch(next);
          }}
          type="checkbox"
        />
        Show all
      </label>
      {mayLeaveQuotes ? <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p> : null}
      {listed.isPending ? <p className={pageStyles.muted}>Loading the images…</p> : null}
      {isListFailed ? (
        <p role="alert">
          The images did not load. {describeRequestError(listed.error)}{' '}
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
      {listed.isSuccess && !listed.hasNextPage && images.length === 0 ? (
        <p className={pageStyles.muted}>
          {isAll
            ? 'No images yet. Images appear here when the assistant draws or imports one.'
            : 'No image is pinned. The assistant pins an image when you ask it to. Tick Show all to see every image.'}
        </p>
      ) : null}
      <ul aria-label="Images" className={grid}>
        {images.map((image) => (
          <ImageTile image={image} key={image.imageID} search={props.search} />
        ))}
      </ul>
      {listed.hasNextPage ? (
        <OlderImages
          error={listed.isFetchNextPageError ? listed.error : null}
          isReading={listed.isFetching}
          key={`${String(isAll)}-${String(parts.length)}`}
          onLoad={loadOlder}
        />
      ) : null}
      <ImagesSettingsPart />
      {openID === undefined ? null : (
        <ImageDialog
          imageID={openID}
          onClose={() => {
            props.onSearch(closed);
          }}
          onForgotten={setMayLeaveQuotes}
          search={props.search}
        />
      )}
    </main>
  );
}
