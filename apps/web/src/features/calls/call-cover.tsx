import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallControls } from './call-controls.tsx';
import { formatCallStatus } from './format-call-status.ts';
import { callSessions } from './session/call-sessions.ts';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

// Mute and hang up on the cover of a locked browser, whose call goes on.
export function CallCover(): ReactNode {
  const session = callSessions.get(useNixieClient().client);

  return session === undefined ? null : <CoveredCall session={session} />;
}

interface CoveredCallProps {
  readonly session: CallSession;
}

function CoveredCall(props: CoveredCallProps): ReactNode {
  const snapshot = useCallSnapshot(props.session);
  const phase = snapshot.phase;

  return phase === 'live' || phase === 'reconnecting' || phase === 'ending' ? (
    <section aria-label="Call in progress" className={pageStyles.rowHeader}>
      <p role="status" className={pageStyles.subheading}>
        {phase === 'live' ? 'You are on a call.' : formatCallStatus(snapshot)}
        {phase !== 'ending' && snapshot.isMuted ? ' Muted' : null}
      </p>
      <CallControls session={props.session} />
    </section>
  ) : null;
}
