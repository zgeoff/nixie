import { css } from '@heynixie/styled-system';
import type { ComponentProps } from 'react';

// it paints over the bottom of an open block, so blocks stand on it
const groundStyles = css({
  backgroundColor: 'border.ground',
  borderRadius: 'ground',
  height: '[2.5px]',
  position: 'relative',
  width: 'full',
  zIndex: 1,
});

export type GroundProps = Omit<ComponentProps<'div'>, 'children' | 'className' | 'style'>;

export function Ground(props: GroundProps) {
  return <div aria-hidden="true" {...props} className={groundStyles} />;
}
