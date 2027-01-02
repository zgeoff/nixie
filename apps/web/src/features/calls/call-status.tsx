import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Icon } from '../../system/design/icon/icon.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CallTime } from './call-time.tsx';
import { formatCallStatus } from './format-call-status.ts';
import { isCallShown } from './is-call-shown.ts';
import type { CallSnapshot } from './types.ts';

const handset = css({
  backgroundColor: 'bright.sky',
  color: 'text.onBright',
  width: '36px',
  height: '36px',
  display: 'grid',
  placeItems: 'center',
  borderRadius: 'block',
  flexShrink: '0',
  '&[data-muted]': { backgroundColor: 'bright.pink' },
});

interface CallStatusProps {
  readonly agentName: string | undefined;
  readonly snapshot: CallSnapshot;
}

export function CallStatus(props: CallStatusProps): ReactNode {
  const snapshot = props.snapshot;
  const isOngoing = isCallShown(snapshot.phase);
  const isMuted = isOngoing && snapshot.phase !== 'ending' && snapshot.isMuted;

  return (
    <div
      className={css({
        display: 'flex',
        alignItems: 'center',
        gap: '2.5',
        minWidth: '0',
        maxWidth: '22rem',
        overflowWrap: 'anywhere',
      })}
    >
      <span className={handset} data-muted={isMuted || undefined}>
        <Icon name="call" size="21" />
      </span>
      <div className={css({ minWidth: '0' })}>
        <div className={pageStyles.actions}>
          <strong className={css({ textStyle: 'panelTitle', lineClamp: '2' })}>
            {props.agentName ?? 'Voice call'}
          </strong>
          {isOngoing && snapshot.startedAtMs !== null ? (
            <CallTime startedAtMs={snapshot.startedAtMs} />
          ) : null}
        </div>
        <p role="status" className={css({ textStyle: 'note' })}>
          <span>{formatCallStatus(snapshot)}</span>
          {isMuted ? ' · Muted' : null}
        </p>
      </div>
    </div>
  );
}
