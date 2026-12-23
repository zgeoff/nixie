import { css, cva } from '@heynixie/styled-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { Menu } from '../components/menu/menu.tsx';
import type { MenuPlace } from '../components/types.ts';
import { Wordmark } from '../components/wordmark/wordmark.tsx';
import type { Device, Theme } from './types.ts';

// a whole screen, fixed to the window, so the room round a story does not move it
const screenStyles = cva({
  base: {
    backgroundColor: 'bg.page',
    color: 'text',
    containerName: '[screen]',
    containerType: 'inline-size',
    height: 'full',
    left: '0',
    overflow: 'hidden',
    position: 'fixed',
    top: '0',
    zIndex: 10,
  },
  variants: {
    device: {
      desktop: { minWidth: '[1280px]', width: 'full' },
      phone: { maxHeight: '[844px]', width: '[390px]' },
    },
  },
});

const wordmarkStyles = css({ left: '[40px]', position: 'absolute', top: '[36px]' });

// scrolls on its own in a window too short for the menu
const menuStyles = css({
  bottom: '0',
  left: '0',
  overflowX: 'hidden',
  overflowY: 'auto',
  paddingBottom: '20',
  paddingLeft: '[40px]',
  paddingTop: '10',
  position: 'absolute',
  scrollbarColor: '[{colors.border.hairline} transparent]',
  scrollbarWidth: 'thin',
  top: '[130px]',
  width: '[240px]',
});

interface ScreenProps {
  readonly children: ReactNode;
  readonly device: Device;

  // where the menu shows the user to be
  readonly place: MenuPlace;
  readonly theme: Theme;
}

// The frame of every screen. On a desktop the menu stays in view beside what the screen shows.
export function Screen(props: ScreenProps) {
  const [place, setPlace] = useState(props.place);

  return (
    <div className={screenStyles({ device: props.device })} data-theme={props.theme}>
      {props.device === 'desktop' && (
        <>
          <div className={wordmarkStyles}>
            <Wordmark size="large" />
          </div>
          <div className={menuStyles}>
            <Menu onSelect={setPlace} selected={place} />
          </div>
        </>
      )}
      {props.children}
    </div>
  );
}
