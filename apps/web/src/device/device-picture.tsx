import type { ReactNode } from 'react';
import { css } from '../styled-system/css';

interface DevicePictureProps {
  readonly source: string;
  readonly fit: 'whole' | 'fill';
  readonly onError?: () => void;
}

const whole = css({ height: '100%', objectFit: 'contain', width: '100%' });

// 'fill' scales the picture to cover the screen, centres it and crops the overflow evenly.
const fill = css({
  height: '100%',
  objectFit: 'cover',
  objectPosition: 'center',
  width: '100%',
});

export function DevicePicture(props: DevicePictureProps): ReactNode {
  return (
    <img
      alt="Picture"
      className={props.fit === 'fill' ? fill : whole}
      data-fit={props.fit}
      onError={props.onError}
      src={props.source}
    />
  );
}
