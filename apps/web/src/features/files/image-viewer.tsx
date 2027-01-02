import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';

export interface ImageViewerProps {
  readonly alt: string;
  readonly onClose: () => void;
  readonly file: Blob;
  readonly source: string;
}

const dialog = css({
  backgroundColor: 'bg.card',
  color: 'text',
  borderRadius: 'panel',
  borderWidth: 'thin',
  borderColor: 'border.slip',
  margin: 'auto',
  maxHeight: 'calc(100dvh - 1rem)',
  maxWidth: 'calc(100vw - 1rem)',
  width: 'fit-content',
  minWidth: 'min(24rem, 100vw - 1rem)',
  padding: '3',
  '&[open]': { display: 'flex', flexDirection: 'column', gap: '3' },
  '&::backdrop': { backgroundColor: 'rgb(0 0 0 / 0.8)' },
});

const frame = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
  overflow: 'auto',
  minWidth: '0',
  minHeight: '0',
  display: 'flex',
  '& img': {
    display: 'block',
    margin: 'auto',
    maxHeight: 'min(78dvh, calc(100dvh - 9rem))',
    maxWidth: 'calc(100vw - 3rem)',
    objectFit: 'contain',
  },
  '&[data-original] img': { maxHeight: 'none', maxWidth: 'none', flexShrink: '0' },
});

export function ImageViewer(props: ImageViewerProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLDivElement>(null);
  const [original, setOriginal] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const element = ref.current;
    const opener = document.activeElement;

    if (element !== null && !element.open) {
      element.showModal();
    }

    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  useEffect(() => {
    if (original) {
      picture.current?.focus();
    }
  }, [original]);

  return (
    <dialog
      aria-label={props.alt}
      className={dialog}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          props.onClose();
        }
      }}
      onClose={props.onClose}
      ref={ref}
    >
      <div
        className={css({
          display: 'flex',
          gap: '2',
          alignItems: 'center',
          justifyContent: 'space-between',
          '& button': { flexShrink: '0' },
        })}
      >
        <h2
          className={css({
            textStyle: 'menuGroup',
            minWidth: '0',
            lineClamp: '2',
            overflowWrap: 'anywhere',
          })}
          title={props.alt}
        >
          {props.alt}
        </h2>
        <Pressable
          aria-label="Close"
          icon="close"
          shape="round"
          kind="plain"
          size="small"
          onClick={props.onClose}
        />
      </div>
      {failed ? (
        <p role="alert">Couldn’t display this image. You can still download it.</p>
      ) : (
        <div
          className={frame}
          ref={picture}
          role="region"
          aria-label={original ? 'Image at actual size' : 'Fitted image'}
          data-original={original || undefined}
          tabIndex={original ? 0 : -1}
        >
          <img
            alt={props.alt}
            src={props.source}
            onError={() => {
              setFailed(true);
            }}
          />
        </div>
      )}
      <div className={pageStyles.rowHeader}>
        {failed ? null : (
          <Pressable
            kind="plain"
            size="small"
            label={original ? 'Fit image' : 'Actual size'}
            onClick={() => {
              setOriginal(!original);
            }}
          />
        )}
        <Pressable
          kind="sky"
          icon="download"
          size="small"
          label="Download"
          aria-label="Download image"
          onClick={() => {
            writeBlobDownload(props.file, props.alt);
          }}
        />
      </div>
    </dialog>
  );
}
