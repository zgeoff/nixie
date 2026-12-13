import type { RegionContent } from '@heynixie/contract';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { FitBox } from './fit-box';
import { formatClock } from './format-clock';
import { formatCountdown } from './format-countdown';

interface TimeValueProps {
  readonly nowMs: number;
  readonly timeZone?: string;
  readonly content: Extract<RegionContent, { kind: 'live' }>;
}

const value = css({ fontVariantNumeric: 'tabular-nums' });
const label = css({ fontSize: '0.4em', opacity: '0.7' });

export function TimeValue(props: TimeValueProps): ReactNode {
  const content = props.content;

  if (content.live === 'clock') {
    const text = formatClock(props.nowMs, content.format, props.timeZone);

    return (
      <FitBox fitKey={text} isCentred>
        <div className={value} data-live="clock">
          {text}
        </div>
      </FitBox>
    );
  }

  const countdown = formatCountdown(Date.parse(content.to), props.nowMs);

  return (
    <FitBox fitKey={`${content.label ?? ''}|${countdown}`} isCentred>
      <div className={value} data-live="countdown">
        {content.label === undefined ? null : <div className={label}>{content.label}</div>}
        {countdown}
      </div>
    </FitBox>
  );
}
