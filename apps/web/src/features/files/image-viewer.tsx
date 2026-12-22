import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { css } from '../../styled-system/css';

export interface ImageViewerProps {
  readonly alt: string;
  readonly onClose: () => void;

  // a blob URL
  readonly source: string;
}

// The dialog takes the room under the page's bar, so nothing in it covers the menu.
const dialog = css({
  backgroundColor: 'transparent',
  borderWidth: '0',
  insetBlockStart: 'token(sizes.appBar)',
  margin: 'auto',
  maxHeight: 'calc(100dvh - token(sizes.appBar))',
  maxWidth: '100vw',
  padding: '4',
  '&::backdrop': { backgroundColor: 'rgb(0 0 0 / 0.8)' },
});

// 5rem holds the dialog's padding, the close button and the gap under it.
const image = css({
  display: 'block',
  marginInline: 'auto',
  maxHeight: 'calc(100dvh - token(sizes.appBar) - 5rem)',
  maxWidth: '90vw',
});

const closeButton = css({
  backgroundColor: 'canvas',
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  color: 'text',
  cursor: 'pointer',
  display: 'block',
  fontSize: 'sm',
  marginBlockEnd: '2',
  marginInlineStart: 'auto',
  paddingBlock: '1',
  paddingInline: '3',
});

// The full-size image of a file, in a dialog that Escape, the close button or a tap outside the
// image closes.
export function ImageViewer(props: ImageViewerProps): ReactNode {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = ref.current;

    if (element !== null && !element.open) {
      element.showModal();
    }
  }, []);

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
      <button className={closeButton} onClick={props.onClose} type="button">
        Close
      </button>
      <img alt={props.alt} className={image} src={props.source} />
    </dialog>
  );
}
