import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { Fragment, useCallback, useEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ImageDialog } from './image-dialog.tsx';
import { ImageTile } from './image-tile.tsx';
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
  gap: '20px',
  '& a': { scrollMarginBlock: '9rem' },
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(12rem, 100%), 1fr))',
  _phone: { gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '12px' },
  listStyleType: 'none',
});

const toolbar = css({
  backgroundColor: 'canvas',
  position: 'sticky',
  top: '0',
  zIndex: '2',
  paddingBlock: '2',
  borderBottomWidth: '1px',
  borderColor: 'border.hairline',
  display: 'flex',
  alignItems: 'center',
  flexWrap: 'wrap',
  gap: '3',
  justifyContent: 'space-between',
  '& label': { minHeight: '44px', cursor: 'pointer', gap: '3', paddingInline: '2.5' },
  '& select': { minWidth: '0', maxWidth: 'full', minHeight: '44px' },
  '@media (max-height: 32rem)': { position: 'static' },
});

// The pinned images, the newest first, or every image.
export function ImagesPage(props: ImagesPageProps): ReactNode {
  const nixie = useNixieClient();
  const list = useRef<HTMLUListElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const settings = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));
  const isAll = props.search.all === true;
  const openID = props.search.image;
  const closed: ImagesSearch = isAll ? { all: true } : {};
  const lastImage = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (openID === undefined && lastImage.current !== undefined) {
      const links = list.current?.querySelectorAll<HTMLAnchorElement>('a[data-picture]') ?? [];

      const previous =
        [...links].find((link) => link.dataset['picture'] === lastImage.current) ?? opener.current;

      opener.current = null;

      if (previous !== null && previous.isConnected) {
        previous.focus();
      } else {
        heading.current?.focus();
      }
    }

    lastImage.current = openID;
  }, [openID]);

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
  const isListFailed = listed.isError && !listed.isFetchNextPageError;
  const images = isListFailed ? [] : parts.flatMap((part) => part.images);
  const index = images.findIndex((image) => image.imageID === openID);

  const dates = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

  const months = Map.groupBy(images, (image) => dates.format(image.madeAtMs));

  return (
    <main className={page}>
      <div className={pageStyles.rowHeader}>
        <h1 className={pageStyles.heading} ref={heading} tabIndex={-1}>
          Images
        </h1>
        <Link to="/drawing-settings" className={pageStyles.sectionLink}>
          Drawing settings
        </Link>
      </div>
      <div className={toolbar}>
        <SegmentedControl
          label="Image collection"
          options={[
            { label: 'Pinned', value: false },
            { label: 'All images', value: true },
          ]}
          value={isAll}
          onChange={(all) => {
            const search: ImagesSearch = all ? { all: true } : {};

            props.onSearch(search);
          }}
        />
        {months.size > 1 ? (
          <select
            aria-label="Jump to month"
            value=""
            onChange={(event) => {
              const month = event.currentTarget.value;
              const first = months.get(month)?.[0];

              const links =
                list.current?.querySelectorAll<HTMLAnchorElement>('a[data-picture]') ?? [];

              const target = [...links].find((link) => link.dataset['picture'] === first?.imageID);

              target?.focus();
              target?.scrollIntoView({ block: 'start' });
            }}
          >
            <option value="" disabled>
              Jump to month
            </option>
            {[...months.keys()].map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {settings.isError ? (
        <div className={pageStyles.actions}>
          <p role="alert">Drawing settings did not load. {describeRequestError(settings.error)}</p>
          <Pressable
            kind="plain"
            size="small"
            label="Retry settings"
            disabled={settings.isFetching}
            onClick={() => {
              void settings.refetch();
            }}
          />
        </div>
      ) : null}
      {settings.isSuccess && !settings.data.providers.some((provider) => provider.isConnected) ? (
        <p className={pageStyles.muted}>
          {settings.data.providers.length === 0
            ? 'No drawing providers are installed.'
            : 'Connect a provider in Drawing settings to draw new images.'}
        </p>
      ) : null}
      {listed.isPending ? (
        <p role="status" className={pageStyles.muted}>
          Loading the images…
        </p>
      ) : null}
      {isListFailed ? (
        <div className={pageStyles.stack}>
          <p role="alert">The images did not load. {describeRequestError(listed.error)}</p>
          <div>
            <Pressable
              kind="plain"
              size="small"
              disabled={listed.isFetching}
              onClick={() => {
                void listed.refetch();
              }}
              label="Retry gallery"
            />
          </div>
        </div>
      ) : null}
      {listed.isSuccess && !listed.hasNextPage && images.length === 0 ? (
        <p className={pageStyles.muted}>
          {isAll
            ? 'No images yet. Images appear here when the assistant draws or imports one.'
            : 'No image is pinned. Ask nixie to pin a favourite, or open All images.'}
        </p>
      ) : null}
      <ul aria-label="Images" className={grid} ref={list}>
        {[...months].map(([month, pictures]) => (
          <Fragment key={month}>
            <li role="presentation" className={css({ gridColumn: '1 / -1' })}>
              <h2 className={pageStyles.subheading}>{month}</h2>
            </li>
            {pictures.map((image) => (
              <ImageTile
                image={image}
                key={image.imageID}
                search={props.search}
                onOpen={(link) => {
                  opener.current = link;
                }}
              />
            ))}
          </Fragment>
        ))}
      </ul>
      {listed.hasNextPage && !isListFailed ? (
        <OlderImages
          error={listed.isFetchNextPageError ? listed.error : null}
          isReading={listed.isFetching}
          key={`${String(isAll)}-${String(parts.length)}`}
          onLoad={loadOlder}
        />
      ) : null}

      {openID === undefined ? null : (
        <ImageDialog
          imageID={openID}
          previous={index > 0 ? images[index - 1]?.imageID : undefined}
          next={index === -1 ? undefined : images[index + 1]?.imageID}
          onClose={() => {
            props.onSearch(closed);
          }}
          search={props.search}
        />
      )}
    </main>
  );
}
