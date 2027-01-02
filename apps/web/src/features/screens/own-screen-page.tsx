import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { BackLink } from '../../system/design/back-link/back-link.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { DrawnScreen } from './drawn-screen.tsx';
import { pickSurface } from './pick-surface.ts';
import { ScreenConnection } from './screen-connection.tsx';
import { ScreenSwitch } from './screen-switch.tsx';
import { useScreenFeed } from './use-screen-feed.ts';

// All the room below the bar, which the shell gives a page that takes it whole.
const whole = css({
  inset: '0',
  position: 'absolute',
  display: 'grid',
  gridTemplateRows: 'auto minmax(0,1fr)',
  gridTemplateColumns: 'minmax(0,1fr)',
});

const empty = css({
  position: 'absolute',
  inset: '0',
  backgroundColor: 'bg.page',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'safe center',
  gap: '3',
  padding: '5',
  textAlign: 'center',
  overflow: 'auto',
  overflowWrap: 'anywhere',
});

// What this browser's own screen shows, inside the app.
export function OwnScreenPage(): ReactNode {
  const held = useScreenFeed();
  const scene = held.state.scene;

  if (scene === null || !scene.isOn) {
    return (
      <main className={empty}>
        <div className={pageStyles.actions}>
          <BackLink label="Screens" to="/screens" />
          <Link className={pageStyles.sectionLink} to="/screen">
            Full window
          </Link>
        </div>
        <h1 className={pageStyles.heading}>{scene?.name ?? 'Screen'}</h1>
        <ScreenConnection state={held.state} />
        {scene === null ? null : (
          <>
            <p>The screen of this browser is off, so the assistant can’t put anything on it.</p>
            <ScreenSwitch isOn={false} />
          </>
        )}
      </main>
    );
  }

  const surface = pickSurface(scene);

  return (
    <main aria-label="Screen" className={whole}>
      <header
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          paddingBlock: '2',
          paddingInline: '4',
          gap: '2',
          borderBottomWidth: '1px',
          borderColor: 'border.hairline',
        })}
      >
        <BackLink label="Screens" to="/screens" />
        <span className={css({ textStyle: 'menuPlace', overflowWrap: 'anywhere' })}>
          {scene.name} · This browser
        </span>
        <Link className={pageStyles.sectionLink} to="/screen">
          Full window
        </Link>
      </header>
      <div className={css({ position: 'relative', minHeight: '0', minWidth: '0' })}>
        <ScreenConnection state={held.state} />
        <DrawnScreen feed={held.feed} scene={scene} />
        {surface.kind === 'blocks' && surface.blocks.length === 0 ? (
          <div className={empty}>
            <h1 className={pageStyles.subheading}>Nothing on this screen yet</h1>
            <p className={pageStyles.muted}>
              Ask nixie to show a picture, text or a widget on {scene.name}.
            </p>
          </div>
        ) : null}
      </div>
    </main>
  );
}
