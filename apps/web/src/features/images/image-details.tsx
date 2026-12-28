import type { InfiniteData } from '@tanstack/react-query';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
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
  readonly onForgotten: () => void;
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
    <>
      <FullPicture alt={nameImage(image)} fileID={image.picture.fileID} />
      <h2 className={pageStyles.subheading}>{nameImage(image)}</h2>
      {image.prompt === null ? null : <p className={words}>{image.prompt}</p>}
      <p className={pageStyles.muted}>
        <ShownTime atMs={image.madeAtMs} />
        {image.isPinned ? ' · Pinned' : null}
      </p>
      {source === null ? null : <p>{source}</p>}
      <EditSource imageID={image.fromImageID} search={props.search} />
      {isForgetting ? (
        <ForgetConfirmation
          label="Forget this picture"
          onClosed={() => {
            setForgetting(false);
          }}
          onForgotten={() => {
            props.onForgotten();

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
      ) : (
        <button
          className={pageStyles.button}
          disabled={isCatchingUp}
          onClick={() => {
            setForgetting(true);
          }}
          type="button"
        >
          Forget
        </button>
      )}
    </>
  );
}

interface FullPictureProps {
  readonly fileID: string;
  readonly alt: string;
}

const picture = css({
  display: 'block',
  marginInline: 'auto',
  maxHeight: 'calc(100dvh - token(sizes.appBar) - 16rem)',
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

  const opened = read.data?.kind === 'opened' ? read.data.file : undefined;
  const url = useBlobURL(opened);

  if (read.isError || (read.data !== undefined && read.data.kind !== 'opened')) {
    return (
      <p className={pageStyles.muted} role="alert">
        The image did not open.{' '}
        <button
          className={pageStyles.button}
          onClick={() => {
            void read.refetch();
          }}
          type="button"
        >
          Open it again
        </button>
      </p>
    );
  }

  return url === null ? (
    <p className={pageStyles.muted} role="status">
      Opening…
    </p>
  ) : (
    <img alt={props.alt} className={picture} src={url} />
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
