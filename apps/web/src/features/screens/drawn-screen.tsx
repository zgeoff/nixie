import { css } from '@heynixie/design-system/css';
import type { Scene } from '@heynixie/screen-page';
import type { ReactNode } from 'react';
import { useRef } from 'react';
import { ScreenSurface } from './screen-surface.tsx';
import type { ScreenFeed } from './types.ts';
import { useReportArea } from './use-report-area.ts';
import { useSendTap } from './use-send-tap.ts';

export interface DrawnScreenProps {
  readonly scene: Scene;
  readonly feed: ScreenFeed;
  readonly onTouch?: () => void;
}

const area = css({ height: '100%', width: '100%' });

// The screen at the size of whatever holds it, which nixie hears of.
export function DrawnScreen(props: DrawnScreenProps): ReactNode {
  const element = useRef<HTMLDivElement>(null);
  const sendTap = useSendTap(props.feed);

  useReportArea(props.feed, element);

  return (
    <div className={area} ref={element}>
      <ScreenSurface
        feed={props.feed}
        onTap={sendTap}
        scene={props.scene}
        {...(props.onTouch === undefined ? {} : { onTouch: props.onTouch })}
      />
    </div>
  );
}
