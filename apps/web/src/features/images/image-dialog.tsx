import { Dialog, Loading, Pressable, ReadFailure } from '@heynixie/design-system';
import { useQuery } from '@tanstack/react-query';
import { Navigate } from '@tanstack/react-router';
import type { ReactNode, RefObject } from 'react';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { PressLink } from '../../system/links/press-link.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildImageQuery } from './build-image-query.ts';
import { EditSource } from './edit-source.tsx';
import { ImageDetails } from './image-details.tsx';
import { nameImage } from './name-image.ts';
import type { ImagesSearch } from './types.ts';

interface ImageDialogProps {
  readonly imageID: string;
  readonly previous: string | undefined;
  readonly next: string | undefined;
  readonly search: ImagesSearch;

  // takes the focus on closing when a link opened the image
  readonly returnFocusTo: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
}

// One image over the page, with what nixie knows of it. Escape, Close or a tap outside closes it.
// A link can hold the ID that the assistant uses, which finds nothing once the image is forgotten, so
// the address then takes the whole ID. Give each image its own dialog, so each opens at its top.
export function ImageDialog(props: ImageDialogProps): ReactNode {
  const nixie = useNixieClient();
  const search = props.search;
  const read = useQuery(buildImageQuery(nixie, props.imageID));

  // After a read that failed, the image it had before may be forgotten.
  const found = read.isError ? undefined : read.data;
  const image = found?.kind === 'kept' ? found.image : undefined;
  const isForgotten = found?.kind === 'forgotten';
  const isGone = read.isError && readRefusalKind(read.error) === 'no-image';

  const retry = () => {
    void read.refetch();
  };

  return (
    <div
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !(event.target instanceof Element) ||
          event.target.closest('dialog, [role=menu]') !==
            event.currentTarget.querySelector('dialog')
        ) {
          return;
        }

        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          const selector = event.key === 'ArrowLeft' ? 'a[data-previous]' : 'a[data-next]';
          const link = event.currentTarget.querySelector<HTMLAnchorElement>(selector);

          if (link !== null) {
            event.preventDefault();
            link.click();
          }
        }
      }}
    >
      <Dialog
        footer={
          <>
            <Pressable
              data-dialog-focus=""
              kind="plain"
              label="Close"
              onClick={props.onClose}
              size="medium"
            />
            {image === undefined || props.previous === undefined ? null : (
              <PressLink
                data-previous=""
                kind="plain"
                label="Previous image"
                replace
                search={{ ...search, image: props.previous }}
                size="medium"
                to="/images"
              />
            )}
            {image === undefined || props.next === undefined ? null : (
              <PressLink
                data-next=""
                kind="plain"
                label="Next image"
                replace
                search={{ ...search, image: props.next }}
                size="medium"
                to="/images"
              />
            )}
          </>
        }
        heading={image === undefined ? pickHeading(isForgotten) : nameImage(image)}
        onDismiss={props.onClose}
        returnFocusTo={props.returnFocusTo}
        size="wide"
      >
        {read.isPending ? <Loading>Loading the image…</Loading> : null}
        {read.isError ? (
          <ReadFailure
            isRetrying={read.isFetching}
            onRetry={isGone ? undefined : retry}
            reason={describeRequestError(read.error)}
          >
            The image did not load.
          </ReadFailure>
        ) : null}
        {isForgotten && found.fromImageID !== null ? (
          <p>
            Edited from <EditSource imageID={found.fromImageID} search={search} />
          </p>
        ) : null}
        {image !== undefined && image.imageID !== props.imageID ? (
          <Navigate replace search={{ ...search, image: image.imageID }} to="/images" />
        ) : null}
        {image !== undefined && image.imageID === props.imageID ? (
          <ImageDetails image={image} search={search} />
        ) : null}
      </Dialog>
    </div>
  );
}

function pickHeading(isForgotten: boolean): string {
  return isForgotten ? 'Forgotten' : 'Image';
}
