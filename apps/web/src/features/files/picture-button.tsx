import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';

interface PictureButtonProps {
  readonly name: string;
  readonly onOpen: () => void;

  // the picture
  readonly children: ReactNode;
}

const button = css({
  cursor: 'zoom-in',
  display: 'grid',
  placeItems: 'center',
  gridTemplateColumns: 'minmax(0, 1fr)',
  gridTemplateRows: 'minmax(0, 1fr)',
  maxWidth: 'full',
  _focusVisible: { outlineOffset: '-3px' },
});

// A picture that opens in full size on a press.
export function PictureButton(props: PictureButtonProps): ReactNode {
  return (
    <button
      aria-label={`Open ${props.name} full size`}
      className={button}
      onClick={props.onOpen}
      type="button"
    >
      {props.children}
    </button>
  );
}
