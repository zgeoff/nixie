import {
  ActionMenu,
  Disclosure,
  FactList,
  ListHeading,
  Loading,
  ReadFailure,
  Stack,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { InfiniteData } from '@tanstack/react-query';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useBlobURL } from '../../system/utils/use-blob-url.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { IMAGE_SUBJECT_TYPE } from './constants.ts';
import { EditList } from './edit-list.tsx';
import { EditSource } from './edit-source.tsx';
import { nameImage } from './name-image.ts';
import type { ImageList, ImagesSearch, ShownImage } from './types.ts';

interface ImageDetailsProps {
  readonly image: ShownImage;
  readonly search: ImagesSearch;
}

// The picture keeps its place beside what nixie knows of it, and goes above it on a small screen.
const columns = css({
  display: 'grid',
  alignItems: 'start',
  gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0, 1.65fr) minmax(17rem,1fr)' },
  gap: '5',
});

const frame = css({
  display: 'grid',
  placeItems: 'center',
  backgroundColor: 'bg.slip',
  borderRadius: 'panel',
  overflow: 'hidden',
  minHeight: '10rem',
  position: { md: 'sticky' },
  top: { md: '0' },
});

// What an open image shows, with the button that forgets it.
export function ImageDetails(props: ImageDetailsProps): ReactNode {
  const image = props.image;
  const search = props.search;
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('images.read');
  const [isForgetting, setForgetting] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);

  const source = match(image.origin)
    .with('drawn', () => 'Drawn by the assistant')
    .with('file', () => 'Imported from a file')
    .with('photo', () => 'Imported from a photo')
    .exhaustive();

  const facts = [
    { label: 'Made', value: <ShownTime atMs={image.madeAtMs} /> },
    { label: 'Size', value: image.size },
    { label: 'Pinned', value: image.isPinned ? 'Yes' : 'No' },
    { label: 'Source', value: source },
    ...(image.fromImageID === null
      ? []
      : [
          {
            label: 'Edited from',
            value: <EditSource imageID={image.fromImageID} search={search} />,
          },
        ]),
    { label: 'ID', value: image.shortID },
  ];

  return (
    <div className={columns}>
      <div className={frame}>
        <FullPicture alt={nameImage(image)} fileID={image.picture.fileID} />
      </div>
      <Stack>
        <ListHeading
          actions={
            <ActionMenu
              items={[
                {
                  label: 'Forget',
                  disabled: isCatchingUp,
                  onSelect: () => {
                    setForgetting(true);
                  },
                },
              ]}
              label="Image actions"
            />
          }
          level={3}
          size="label"
          title="Details"
        />
        <FactList facts={facts} />
        {image.prompt === null ? null : (
          <Stack gap="tight">
            <ListHeading level={3} size="label" title="Prompt" />
            <p className={css({ whiteSpace: 'pre-wrap' })}>{image.prompt}</p>
          </Stack>
        )}
        <Disclosure
          label="Edits"
          onToggle={(event) => {
            setHasEdits(event.currentTarget.open);
          }}
        >
          {hasEdits ? <EditList imageID={image.imageID} search={search} /> : null}
        </Disclosure>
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
      </Stack>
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
  maxHeight: { base: '42dvh', md: 'calc(100dvh - 16rem)' },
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
  const isBroken = broken !== null && broken === url;

  const retry = async (): Promise<void> => {
    await read.refetch();

    setBroken(null);
  };

  if (isBroken || read.isError || (read.data !== undefined && read.data.kind !== 'opened')) {
    return (
      <ReadFailure
        isRetrying={read.isFetching}
        onRetry={() => {
          void retry();
        }}
      >
        {isBroken ? 'Your browser couldn’t display this image.' : 'The image did not open.'}
      </ReadFailure>
    );
  }

  return url === null ? (
    <Loading>Opening…</Loading>
  ) : (
    <img
      alt={props.alt}
      className={picture}
      onError={() => {
        setBroken(url);
      }}
      src={url}
    />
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
