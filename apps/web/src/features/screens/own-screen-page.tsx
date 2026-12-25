import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { DrawnScreen } from './drawn-screen.tsx';
import { ScreenSwitch } from './screen-switch.tsx';
import { useScreenFeed } from './use-screen-feed.ts';

// All the room below the bar, which the shell gives a page that takes it whole.
const whole = css({ inset: '0', position: 'absolute' });

const note = css({
  backgroundColor: 'black',
  color: 'white',
  fontSize: 'sm',
  insetBlockStart: '2',
  insetInlineStart: '2',
  paddingBlock: '1',
  paddingInline: '3',
  position: 'absolute',
  zIndex: '1',
});

// What this browser's own screen shows, inside the app.
export function OwnScreenPage(): ReactNode {
  const held = useScreenFeed();
  const connection = held.state.connection;
  const scene = held.state.scene;

  if (scene !== null && !scene.isOn) {
    return (
      <main className={pageStyles.page}>
        <h1 className={pageStyles.heading}>Screen</h1>
        <p>The screen of this browser is off, so the assistant can’t put anything on it.</p>
        <ScreenSwitch isOn={false} />
      </main>
    );
  }

  return (
    <main aria-label="Screen" className={whole}>
      {connection === 'open' ? null : (
        <p className={note} role="status">
          {connection === 'refused' ? 'nixie refused this screen.' : 'Connecting to nixie…'}
        </p>
      )}
      {scene === null ? null : <DrawnScreen feed={held.feed} scene={scene} />}
    </main>
  );
}
