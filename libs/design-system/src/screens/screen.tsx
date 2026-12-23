import { css, cva, cx } from '@heynixie/styled-system';
import type { ReactNode } from 'react';

// a whole screen, fixed at the top left of the window, so the room round a story does not move it
const screenStyles = css({
  backgroundColor: 'bg.page',
  color: 'text',
  containerName: '[screen]',
  containerType: 'inline-size',
  left: '0',
  overflowX: 'hidden',
  overflowY: 'auto',
  position: 'fixed',
  top: '0',
  zIndex: 10,
});

const sizeStyles = cva({
  variants: {
    device: {
      desktop: { height: '[900px]', width: '[1440px]' },
      phone: { height: '[844px]', width: '[390px]' },
    },
  },
});

export interface ScreenProps {
  readonly children: ReactNode;
  readonly device: 'desktop' | 'phone';
  readonly theme: 'dark' | 'light';
}

export function Screen(props: ScreenProps) {
  return (
    <div
      className={cx(screenStyles, sizeStyles({ device: props.device }))}
      data-theme={props.theme}
    >
      {props.children}
    </div>
  );
}
