import type { InfiniteData } from '@tanstack/react-query';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runRead } from '../../system/act/run-read.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { IMAGE_SUBJECT_TYPE } from './constants.ts';
import { EditSource } from './edit-source.tsx';
import { nameImage } from './name-image.ts';
import type { ImageList, ImagesSearch, ShownImage } from './types.ts';

export interface ImageDetailsProps {
  readonly image: ShownImage;
  readonly search: ImagesSearch;
}

const words = css({ whiteSpace: 'pre-wrap' });

// What an open image shows, with the button that forgets it.
export function ImageDetails(props: ImageDetailsProps): ReactNode {
  const image = props.image;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('images.read');
  const [isForgetting, setForgetting] = useState(false);

  const source = match(image.origin)
    .with('drawn', () => null)
    .with('file', () => 'Imported from a file')
    .with('photo', () => 'Imported from a photo')
    .exhaustive();

  return (
    <div
      className={css({
        display: 'grid',
        alignItems: 'start',
        gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0, 1.65fr) minmax(17rem,1fr)' },
        gap: '5',
      })}
    >
      <div
        className={css({
          display: 'grid',
          placeItems: 'center',
          backgroundColor: 'bg.slip',
          borderRadius: 'panel',
          overflow: 'hidden',
          minHeight: '10rem',
          position: { md: 'sticky' },
          top: { md: '4rem' },
        })}
      >
        <FullPicture alt={nameImage(image)} fileID={image.picture.fileID} />
      </div>
      <div className={pageStyles.stack}>
        <div className={pageStyles.rowHeader}>
          <h2 className={pageStyles.subheading}>{nameImage(image)}</h2>
          <ActionMenu
            label="Image actions"
            items={[
              {
                label: 'Forget',
                disabled: isCatchingUp,
                onSelect: () => {
                  setForgetting(true);
                },
              },
            ]}
          />
        </div>

        <p className={pageStyles.muted}>
          <ShownTime atMs={image.madeAtMs} />
          {' · '}
          {image.size}
          {' · '}
          {image.isPinned ? 'Pinned' : 'Not pinned'}
        </p>
        {source === null ? null : <p>{source}</p>}
        <EditSource imageID={image.fromImageID} search={props.search} />
        <ImageEdits image={image} search={props.search} />
        {isForgetting ? (
          <ForgetConfirmation
            label="Forget this picture"
            onClosed={() => {
              setForgetting(false);
            }}
            onForgotten={() => {
              // The words go at once, because the reads after the forget can be slow or fail.
              void queryClient.resetQueries({ queryKey: buildOperationKey('images.read') });

              queryClient.setQueriesData<InfiniteData<ImageList>>(
                { queryKey: [...buildOperationKey('images.list'), 'pages'] },
                (listed) => listed && removeImage(listed, image.imageID),
              );

              void queryClient.invalidateQueries({ queryKey: buildOperationKey('images.list') });
            }}
            question="Forget this picture for good? nixie erases the picture, its prompt and its name. If nixie sent it in the conversation, the message stays without the picture. A photo or file you sent stays."
            shownBy="images.read"
            subject={{ type: IMAGE_SUBJECT_TYPE, id: image.imageID }}
          />
        ) : null}
        {image.prompt === null ? null : (
          <div>
            <h3 className={css({ textStyle: 'menuPlace', marginBottom: '1' })}>Prompt</h3>
            <p className={words}>{image.prompt}</p>
          </div>
        )}
      </div>
    </div>
  );
}

interface FullPictureProps {
  readonly fileID: string;
  readonly alt: string;
}

const picture = css({
  display: 'block',
  marginInline: 'auto',
  maxHeight: { base: '42dvh', md: 'calc(100dvh - token(sizes.appBar) - 7rem)' },
  maxWidth: 'full',
  minHeight: '8rem',
  objectFit: 'contain',
});

function FullPicture(props: FullPictureProps): ReactNode {
  const nixie = useNixieClient();

  const read = useQuery({
    queryKey: ['file', props.fileID],
    queryFn: () => nixie.client.openFile(props.fileID),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });

  const [broken, setBroken] = useState<string | null>(null);
  const opened = read.data?.kind === 'opened' ? read.data.file : undefined;
  const url = useBlobURL(opened);

  const retry = async (): Promise<void> => {
    await read.refetch();

    setBroken(null);
  };

  if (
    (broken !== null && broken === url) ||
    read.isError ||
    (read.data !== undefined && read.data.kind !== 'opened')
  ) {
    return (
      <div
        className={css({
          display: 'grid',
          gap: '3',
          padding: '4',
          justifyItems: 'center',
          textAlign: 'center',
        })}
      >
        <p role="alert">
          {broken !== null && broken === url
            ? 'Your browser couldn’t display this image.'
            : 'The image did not open.'}
        </p>
        <Pressable
          kind="plain"
          size="medium"
          label="Retry picture"
          onClick={() => {
            void retry();
          }}
          disabled={read.isFetching}
        />
      </div>
    );
  }

  return url === null ? (
    <p className={pageStyles.muted} role="status">
      Opening…
    </p>
  ) : (
    <img
      alt={props.alt}
      className={picture}
      src={url}
      onError={() => {
        setBroken(url);
      }}
    />
  );
}

function ImageEdits(props: ImageDetailsProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <div>
      <Pressable
        size="small"
        kind="plain"
        aria-expanded={isOpen}
        label={isOpen ? 'Hide edits' : 'Show edits'}
        onClick={() => {
          setOpen(!isOpen);
        }}
      />
      {isOpen ? <EditList image={props.image} search={props.search} /> : null}
    </div>
  );
}

const firstPage: string | null = null;

function EditList(props: ImageDetailsProps): ReactNode {
  const nixie = useNixieClient();
  const imageID = props.image.imageID;

  const edits = useInfiniteQuery({
    gcTime: 0,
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

  const rows = edits.data?.pages.flatMap((part) => part.images) ?? [];
  const failed = edits.isError && !edits.isFetchNextPageError;

  return (
    <div className={css({ marginTop: '2', display: 'grid', gap: '2' })}>
      {edits.isPending ? <p role="status">Looking for edits…</p> : null}
      {edits.isError ? (
        <p role="alert">The edits did not load. {describeRequestError(edits.error)}</p>
      ) : null}
      {failed ? (
        <Pressable
          size="small"
          kind="plain"
          label="Retry edits"
          disabled={edits.isFetching}
          onClick={() => {
            void edits.refetch();
          }}
        />
      ) : null}
      {edits.isSuccess && rows.length === 0 && !edits.hasNextPage ? (
        <p className={pageStyles.muted}>No saved edits of this image.</p>
      ) : null}
      {!failed && rows.length > 0 ? (
        <ul aria-label="Edits" className={pageStyles.list}>
          {rows.map((row) => (
            <li key={row.imageID} className={pageStyles.rowHeader}>
              <Link
                to="/images"
                search={{ ...props.search, image: row.imageID }}
                className={pageStyles.sectionLink}
              >
                {nameImage(row)}
              </Link>
              <span className={pageStyles.muted}>
                <ShownTime atMs={row.madeAtMs} />
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {!failed && edits.hasNextPage ? (
        <Pressable
          size="small"
          kind="plain"
          disabled={edits.isFetching}
          label="Load more edits"
          onClick={() => {
            void edits.fetchNextPage();
          }}
        />
      ) : null}
    </div>
  );
}

function removeImage(listed: InfiniteData<ImageList>, imageID: string): InfiniteData<ImageList> {
  return {
    ...listed,
    pages: listed.pages.map((part) => ({
      ...part,
      images: part.images.filter((image) => image.imageID !== imageID),
    })),
  };
}
