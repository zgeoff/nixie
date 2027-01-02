import { Empty, Inline, Page, PageHeader } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { BackLink } from '../../system/links/back-link.tsx';
import { PressLink } from '../../system/links/press-link.ts';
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

const head = css({ paddingBlock: '4', paddingInline: { base: '4', md: '6' } });

// Covers the black of a screen with nothing on it.
const blank = css({
  position: 'absolute',
  inset: '0',
  backgroundColor: 'bg.page',
  borderTopWidth: '1px',
  borderColor: 'border.hairline',
  display: 'grid',
  placeContent: 'safe center',
  padding: '5',
  textAlign: 'center',
  overflow: 'auto',
});

// What this browser's own screen shows, inside the app.
export function OwnScreenPage(): ReactNode {
  const held = useScreenFeed();
  const scene = held.state.scene;

  const header = (
    <PageHeader
      actions={<PressLink kind="plain" label="Full window" size="medium" to="/screen" />}
      back={<BackLink label="All screens" to="/screens" />}
      facts={scene?.name}
      title="This browser's screen"
    />
  );

  if (scene === null || !scene.isOn) {
    return (
      <Page>
        {header}
        <ScreenConnection state={held.state} />
        {scene === null ? null : (
          <>
            <p>This screen is off, so the assistant can’t put anything on it.</p>
            <Inline>
              <ScreenSwitch isOn={false} />
            </Inline>
          </>
        )}
      </Page>
    );
  }

  const surface = pickSurface(scene);

  return (
    <main className={whole}>
      <div className={head}>{header}</div>
      <div className={css({ position: 'relative', minHeight: '0', minWidth: '0' })}>
        <ScreenConnection state={held.state} />
        <DrawnScreen feed={held.feed} scene={scene} />
        {surface.kind === 'blocks' && surface.blocks.length === 0 ? (
          <div className={blank}>
            <Empty title="Nothing on this screen yet">
              Ask nixie to show a picture, text or a widget on {scene.name}.
            </Empty>
          </div>
        ) : null}
      </div>
    </main>
  );
}
