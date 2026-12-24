import type { Scene } from '@heynixie/screen-page';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { LayoutGrid } from './layout-grid.tsx';
import { PageRegion } from './page-region.tsx';
import { pickSurface } from './pick-surface.ts';
import { SceneBlocks } from './scene-blocks.tsx';
import type { ScreenFeed } from './types.ts';
import { useSendTap } from './use-send-tap.ts';

export interface ScreenSurfaceProps {
  readonly scene: Scene;
  readonly feed: ScreenFeed;
  readonly onTouch?: () => void;
}

const area = css({ height: '100%', position: 'relative', width: '100%' });

// A layout that something covers stays loaded at its size, so its pages keep running.
const covered = css({
  inset: '0',
  pointerEvents: 'none',
  position: 'absolute',
  visibility: 'hidden',
});

// Everything that a screen shows, at the size of whatever holds it.
export function ScreenSurface(props: ScreenSurfaceProps): ReactNode {
  const feed = props.feed;
  const scene = props.scene;
  const surface = pickSurface(scene);
  const sendTap = useSendTap(feed);

  return (
    <div className={area}>
      {scene.layout === null ? null : (
        <div className={surface.kind === 'layout' ? area : covered}>
          <LayoutGrid
            layout={scene.layout}
            renderPage={(page, region) => (
              <PageRegion
                feed={feed}
                key={`${page.shownID}/${page.path}`}
                onSend={(event) => {
                  sendTap({
                    region,
                    page,
                    name: event.name,
                    data: event.data,
                    wantsWake: event.wake,
                  });
                }}
                onTouch={props.onTouch ?? ignoreTouch}
                page={page}
                region={region}
              />
            )}
          />
        </div>
      )}
      {surface.kind === 'layout' ? null : <SceneBlocks blocks={surface.blocks} />}
    </div>
  );
}

function ignoreTouch(): void {}
