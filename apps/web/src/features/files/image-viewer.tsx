import { Dialog, Pressable } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { writeBlobDownload } from '../../system/utils/write-blob-download.ts';

export interface ImageViewerProps {
  readonly alt: string;
  readonly onClose: () => void;
  readonly file: Blob;
  readonly source: string;
}

const frame = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'panelField',
  display: 'flex',
  minWidth: '0',
  overflow: 'auto',
  '&, & img': { maxHeight: 'max(10rem, 100dvh - 15rem)' },
  '& img': { display: 'block', margin: 'auto', maxWidth: 'full', objectFit: 'contain' },
  '&[data-original] img': { maxHeight: 'none', maxWidth: 'none', flexShrink: '0' },
});

export function ImageViewer(props: ImageViewerProps): ReactNode {
  const picture = useRef<HTMLDivElement>(null);
  const [original, setOriginal] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (original) {
      picture.current?.focus();
    }
  }, [original]);

  return (
    <Dialog
      footer={
        <>
          <Pressable
            aria-label="Download image"
            icon="download"
            kind="sky"
            label="Download"
            onClick={() => {
              writeBlobDownload(props.file, props.alt);
            }}
            size="medium"
          />
          {failed ? null : (
            <Pressable
              kind="plain"
              label={original ? 'Fit image' : 'Actual size'}
              onClick={() => {
                setOriginal(!original);
              }}
              size="medium"
            />
          )}
          <Pressable
            data-dialog-focus=""
            kind="plain"
            label="Close"
            onClick={props.onClose}
            size="medium"
          />
        </>
      }
      heading={props.alt}
      onDismiss={props.onClose}
      size="wide"
    >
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
    </Dialog>
  );
}
