import { cva, cx } from '@heynixie/styled-system';
import type { ReactNode } from 'react';

// a whole screen, fixed at the top left of the window, so the room round a story does not move it
const screenStyles = cva({
  base: {
    color: 'text',
    containerName: '[screen]',
    containerType: 'inline-size',
    left: '0',
    position: 'fixed',
    top: '0',
    zIndex: 10,
  },
  variants: {
    isOver: {
      false: { backgroundColor: 'bg.page', overflowX: 'hidden', overflowY: 'auto' },
      true: { '& > *': { pointerEvents: 'auto' }, pointerEvents: 'none' },
    },
  },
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

  // stays in place over the screen while it scrolls
  readonly over?: ReactNode;
  readonly theme: 'dark' | 'light';
}

export function Screen(props: ScreenProps) {
  return (
    <>
      <div
        className={cx(screenStyles({ isOver: false }), sizeStyles({ device: props.device }))}
        data-theme={props.theme}
      >
        {props.children}
      </div>
      {props.over !== undefined && props.over !== false && (
        <div
          className={cx(screenStyles({ isOver: true }), sizeStyles({ device: props.device }))}
          data-theme={props.theme}
        >
          {props.over}
        </div>
      )}
    </>
  );
}
