import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

export interface CallControlsProps {
  readonly session: CallSession;
}

// Mute and hang up, for the thread's page, the bar and the lock's cover.
export function CallControls(props: CallControlsProps): ReactNode {
  const session = props.session;
  const snapshot = useCallSnapshot(session);
  const isEnding = snapshot.phase === 'ending';

  return (
    <div className={pageStyles.actions}>
      {isEnding ? null : (
        <Pressable
          kind="plain"
          size="medium"
          icon="mic"
          label={snapshot.isMuted ? 'Unmute' : 'Mute'}
          aria-pressed={snapshot.isMuted}
          onClick={session.toggleMute}
        />
      )}
      <Pressable
        kind="pink"
        size="medium"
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
