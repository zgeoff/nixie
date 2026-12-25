import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

export interface CallControlsProps {
  readonly session: CallSession;
}

// Mute and hang up, for the Calls page, the bar and the lock's cover.
export function CallControls(props: CallControlsProps): ReactNode {
  const session = props.session;
  const snapshot = useCallSnapshot(session);
  const isEnding = snapshot.phase === 'ending';

  return (
    <div className={pageStyles.actions}>
      {isEnding ? null : (
        <button
          aria-pressed={snapshot.isMuted}
          className={pageStyles.button}
          onClick={session.toggleMute}
          type="button"
        >
          {snapshot.isMuted ? 'Unmute' : 'Mute'}
        </button>
      )}
      <button
        className={pageStyles.button}
        disabled={isEnding && !snapshot.hasHangUpFailed}
        onClick={() => {
          void session.hangUp();
        }}
        type="button"
      >
        Hang up
      </button>
      {snapshot.hasHangUpFailed ? (
        <span role="alert">The hang up did not finish. Try again.</span>
      ) : null}
    </div>
  );
}
