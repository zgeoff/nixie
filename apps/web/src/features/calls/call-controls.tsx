import { Inline, Pressable, errorWordsStyles } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

interface CallControlsProps {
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

  const buttons = (
    <Inline>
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
        <span className={errorWordsStyles} role="alert">
          The hang up did not finish. Try again.
        </span>
      ) : null}
    </Inline>
  );

  return compact ? (
    <div className={css({ flexShrink: '0', maxWidth: '55%' })}>{buttons}</div>
  ) : (
    buttons
  );
}
