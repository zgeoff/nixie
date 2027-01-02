import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

export interface CallControlsProps {
  readonly session: CallSession;
  readonly compact?: boolean;
}

// Mute and hang up, for the thread's page, the bar and the lock's cover.
export function CallControls(props: CallControlsProps): ReactNode {
  const session = props.session;
  const compact = props.compact ?? false;
  const snapshot = useCallSnapshot(session);
  const isEnding = snapshot.phase === 'ending';
  const mute = snapshot.isMuted ? 'Unmute' : 'Mute';

  const microphone = compact ? (
    <Pressable
      kind={snapshot.isMuted ? 'sky' : 'plain'}
      size="medium"
      shape="round"
      icon="mic"
      aria-label={mute}
      title={mute}
      aria-pressed={snapshot.isMuted}
      onClick={session.toggleMute}
    />
  ) : (
    <Pressable
      kind="plain"
      size="medium"
      icon="mic"
      label={mute}
      aria-pressed={snapshot.isMuted}
      onClick={session.toggleMute}
    />
  );

  return (
    <div
      className={
        compact
          ? css({
              display: 'flex',
              alignItems: 'center',
              gap: '2',
              flexShrink: '0',
              maxWidth: '55%',
              flexWrap: 'wrap',
            })
          : pageStyles.actions
      }
    >
      {isEnding ? null : microphone}
      <Pressable
        kind="pink"
        size={compact ? 'small' : 'medium'}
        label="Hang up"
        disabled={isEnding && !snapshot.hasHangUpFailed}
        onClick={() => {
          void session.hangUp();
        }}
      />
      {snapshot.hasHangUpFailed ? (
        <span role="alert">The hang up did not finish. Try again.</span>
      ) : null}
    </div>
  );
}
