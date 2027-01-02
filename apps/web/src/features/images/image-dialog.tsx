import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useLayoutEffect, useRef } from 'react';
import { css } from '../../styled-system/css';
import { readRefusalKind } from '../../system/act/read-refusal-kind.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { buildImageQuery } from './build-image-query.ts';
import { EditSource } from './edit-source.tsx';
import { ImageDetails } from './image-details.tsx';
import type { ImagesSearch } from './types.ts';

export interface ImageDialogProps {
  readonly imageID: string;
  readonly previous: string | undefined;
  readonly next: string | undefined;
  readonly search: ImagesSearch;
  readonly onClose: () => void;
}

// The dialog takes the room under the page's bar, so nothing in it covers the menu.
const dialog = css({
  backgroundColor: 'bg.card',
  borderColor: 'border.card',
  borderWidth: 'block',
  borderRadius: 'card',
  color: 'text',
  insetBlockStart: 'token(sizes.appBar)',
  margin: 'auto',
  maxHeight: 'calc(100dvh - token(sizes.appBar))',
  width: 'min(64rem, 100vw - 16px)',
  maxWidth: 'calc(100vw - 16px)',
  overflowWrap: 'anywhere',
  overflowY: 'auto',
  scrollPaddingTop: '64px',
  padding: '0',
  _backdrop: { backgroundColor: 'scrim' },
});

const content = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  minWidth: '0',
  paddingInline: { base: '3', md: '5' },
  paddingBottom: '5',
});

// One image over the page, with what nixie knows of it. Escape, Close or a tap outside closes it.
// A link can hold the ID that the assistant uses, which finds nothing once the image is forgotten, so
// the address then takes the whole ID.
export function ImageDialog(props: ImageDialogProps): ReactNode {
  const nixie = useNixieClient();
  const ref = useRef<HTMLDialogElement>(null);
  const read = useQuery(buildImageQuery(nixie, props.imageID));

  // After a read that failed, the image it had before may be forgotten.
  const found = read.isError ? undefined : read.data;
  const close = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;

    if (element !== null && !element.open) {
      element.showModal();
    }

    if (element !== null) {
      element.scrollTop = 0;
      close.current?.focus();
    }
  }, [props.imageID]);

  return (
    <dialog
      aria-label="Image"
      className={dialog}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          props.onClose();
        }
      }}
      onKeyDown={(event) => {
        if (
          event.defaultPrevented ||
          event.altKey ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          !(event.target instanceof Element) ||
          event.target.closest('dialog, [role=menu]') !== event.currentTarget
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
      onClose={props.onClose}
      ref={ref}
    >
      <div className={content}>
        <div
          className={css({
            position: 'sticky',
            top: '0',
            backgroundColor: 'bg.card',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '3',
            paddingBlock: '2',
            zIndex: '1',
          })}
        >
          <span className={pageStyles.muted}>
            {found?.kind === 'kept' ? found.image.shortID : 'Image'}
          </span>
          <Pressable
            ref={close}
            shape="round"
            icon="close"
            size="medium"
            kind="plain"
            aria-label="Close"
            onClick={props.onClose}
          />
        </div>
        {found?.kind === 'kept' && (props.previous !== undefined || props.next !== undefined) ? (
          <nav
            aria-label="Browse images"
            className={css({
              display: 'flex',
              gap: '2',
              flexWrap: 'wrap',
              alignItems: 'center',
              '& [data-previous]': {
                flexDirection: 'row-reverse',
                '&::after': { transform: 'rotate(-135deg)' },
              },
              '& [data-next]': { marginInlineStart: 'auto' },
            })}
          >
            {props.previous === undefined ? null : (
              <Link
                replace
                data-previous=""
                className={pageStyles.sectionLink}
                to="/images"
                search={{ ...props.search, image: props.previous }}
              >
                Previous image
              </Link>
            )}
            {props.next === undefined ? null : (
              <Link
                replace
                data-next=""
                className={pageStyles.sectionLink}
                to="/images"
                search={{ ...props.search, image: props.next }}
              >
                Next image
              </Link>
            )}
          </nav>
        ) : null}
        {read.isPending ? (
          <p className={pageStyles.muted} role="status">
            Loading the image…
          </p>
        ) : null}
        {read.isError ? (
          <div className={pageStyles.stack}>
            <p role="alert">The image did not load. {describeRequestError(read.error)}</p>
            {readRefusalKind(read.error) === 'no-image' ? null : (
              <div>
                <Pressable
                  kind="plain"
                  size="medium"
                  disabled={read.isFetching}
                  onClick={() => {
                    void read.refetch();
                  }}
                  label="Retry image"
                />
              </div>
            )}
          </div>
        ) : null}
        {found?.kind === 'forgotten' ? (
          <>
            <h2 className={pageStyles.subheading}>Forgotten</h2>
            <EditSource imageID={found.fromImageID} search={props.search} />
          </>
        ) : null}
        {found?.kind === 'kept' && found.image.imageID !== props.imageID ? (
          <Navigate replace search={{ ...props.search, image: found.image.imageID }} to="/images" />
        ) : null}
        {found?.kind === 'kept' && found.image.imageID === props.imageID ? (
          <ImageDetails image={found.image} key={found.image.imageID} search={props.search} />
        ) : null}
      </div>
    </dialog>
  );
}
