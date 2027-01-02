import {
  Empty,
  LoadMore,
  Loading,
  Notice,
  Page,
  PageHeader,
  SearchToolbar,
  Section,
  SegmentedControl,
  Select,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { buildSearchOptions } from '../../system/act/build-search-options.ts';
import { ReadProblem } from '../../system/act/read-problem.tsx';
import { runRead } from '../../system/act/run-read.ts';
import { useKeptMatches } from '../../system/act/use-kept-matches.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { ImageDialog } from './image-dialog.tsx';
import { ImageTile } from './image-tile.tsx';
import type { ImagesSearch } from './types.ts';

interface ImagesPageProps {
  readonly search: ImagesSearch;
  readonly onSearch: (search: ImagesSearch) => void;
}

const pageSize = 30;
const firstPage: string | null = null;

const grid = css({
  display: 'grid',
  gap: '20px',
  '& a': { scrollMarginBlock: '9rem' },
  gridTemplateColumns: 'repeat(auto-fill, minmax(min(12rem, 100%), 1fr))',
  _phone: { gridTemplateColumns: 'repeat(2, minmax(0,1fr))', gap: '12px' },
  listStyleType: 'none',
});

// The pinned images, the newest first, or every image.
export function ImagesPage(props: ImagesPageProps): ReactNode {
  const nixie = useNixieClient();
  const gallery = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const settings = useQuery(buildOperationQuery(nixie, 'images.read-settings', {}));
  const isAll = props.search.all === true;
  const openID = props.search.image;
  const closed: ImagesSearch = isAll ? { all: true } : {};
  const lastImage = useRef<string | undefined>(undefined);

  const findTile = (imageID: string | undefined) =>
    [...(gallery.current?.querySelectorAll<HTMLAnchorElement>('a[data-picture]') ?? [])].find(
      (link) => link.dataset['picture'] === imageID,
    );

  // You may have gone on to other images since you opened the first one, so the last one shown takes
  // the focus.
  useEffect(() => {
    if (openID === undefined && lastImage.current !== undefined) {
      findTile(lastImage.current)?.focus();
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
    ...buildSearchOptions(),
  });

  const canDraw = settings.data?.providers.some((provider) => provider.isConnected) === true;
  const matches = useKeptMatches(listed);
  const isListFailed = listed.isError && !listed.isFetchNextPageError;
  const images = matches?.pages.flatMap((part) => part.images) ?? [];
  const isWaiting = listed.isPending || (listed.isPlaceholderData && images.length === 0);
  const hasAnswer = listed.isSuccess && !listed.isPlaceholderData;
  const index = images.findIndex((image) => image.imageID === openID);

  const dates = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

  const months = Map.groupBy(images, (image) => dates.format(image.madeAtMs));

  return (
    <Page>
      <PageHeader
        actions={
          <PressLink kind="plain" label="Drawing settings" size="medium" to="/drawing-settings" />
        }
        title="Images"
        titleRef={heading}
      />
      <SearchToolbar
        isSticky
        search={
          <SegmentedControl
            label="Image collection"
            onChange={(all) => {
              const search: ImagesSearch = all ? { all: true } : {};

              props.onSearch(search);
            }}
            options={[
              { label: 'Pinned', value: false },
              { label: 'All images', value: true },
            ]}
            value={isAll}
          />
        }
      >
        {months.size > 1 ? (
          <Select
            label="Jump to month"
            labelPlacement="hidden"
            onChange={(event) => {
              const target = findTile(months.get(event.currentTarget.value)?.[0]?.imageID);

              target?.focus();
              target?.scrollIntoView({ block: 'start' });
            }}
            value=""
          >
            <option disabled value="">
              Jump to month
            </option>
            {[...months.keys()].map((month) => (
              <option key={month} value={month}>
                {month}
              </option>
            ))}
          </Select>
        ) : null}
      </SearchToolbar>
      <ReadProblem read={settings}>The drawing settings did not load.</ReadProblem>
      {settings.data !== undefined && !canDraw ? (
        <Notice tone="plain">
          {settings.data.providers.length === 0
            ? 'No drawing providers are installed.'
            : 'No account can draw. Connect one from Drawing settings.'}
        </Notice>
      ) : null}
      {isWaiting ? <Loading>Loading the images…</Loading> : null}
      {isListFailed ? (
        <ReadProblem read={listed} showsEarlier={listed.data === undefined && images.length > 0}>
          The images did not load.
        </ReadProblem>
      ) : null}
      {hasAnswer && !listed.hasNextPage && images.length === 0 ? (
        <Empty>
          {isAll
            ? 'No images yet. They appear here once the assistant draws or imports one.'
            : 'No image is pinned. Ask the assistant to pin one, or open All images.'}
        </Empty>
      ) : null}
      <Stack aria-busy={listed.isPlaceholderData} gap="loose" ref={gallery}>
        {[...months].map(([month, pictures]) => (
          <Section key={month} title={month}>
            <ul aria-label={month} className={grid}>
              {pictures.map((image) => (
                <ImageTile image={image} key={image.imageID} search={props.search} />
              ))}
            </ul>
          </Section>
        ))}
      </Stack>
      {listed.hasNextPage && !isListFailed ? (
        <LoadMore
          failure={
            listed.isFetchNextPageError
              ? `The older images did not load. ${describeRequestError(listed.error)}`
              : undefined
          }
          isLoading={listed.isFetching}
          label="Show older images"
          loadsOnScroll
          onLoad={() => {
            void listed.fetchNextPage();
          }}
        />
      ) : null}
      {openID === undefined ? null : (
        <ImageDialog
          imageID={openID}
          key={openID}
          next={index === -1 ? undefined : images[index + 1]?.imageID}
          onClose={() => {
            props.onSearch(closed);
          }}
          previous={index > 0 ? images[index - 1]?.imageID : undefined}
          returnFocusTo={heading}
          search={props.search}
        />
      )}
    </Page>
  );
}
