import { css, cx } from '@heynixie/styled-system';
import type { ReactNode } from 'react';
import type { MenuPlace } from '../components/types.ts';
import { Screen } from './screen.tsx';
import type { Device, Theme } from './types.ts';

const mainStyles = css({ display: 'flex', flexDirection: 'column', position: 'absolute' });

const desktopStyles = css({
  bottom: '0',
  left: '[300px]',
  maxWidth: '[1140px]',
  paddingRight: '[40px]',
  paddingTop: '[34px]',
  right: '0',
  top: '0',
});

// the top 47 pixels stay empty, where a phone shows its clock and battery
const phoneStyles = css({ inset: '0', paddingInline: '20', paddingTop: '[64px]' });

interface PageFrameProps {
  readonly children: ReactNode;
  readonly device: Device;
  readonly place: MenuPlace;
  readonly theme: Theme;

  // the name of the page and its search, which stay in view
  readonly top: ReactNode;
}

// A page beside the menu, as high as the window. It never scrolls as a whole: each page puts what is
// long in a scroll area of its own.
export function PageFrame(props: PageFrameProps) {
  const deviceStyles = props.device === 'phone' ? phoneStyles : desktopStyles;

  return (
    <Screen device={props.device} place={props.place} theme={props.theme}>
      <main className={cx(mainStyles, deviceStyles)}>
        {props.top}
        {props.children}
      </main>
    </Screen>
  );
}
