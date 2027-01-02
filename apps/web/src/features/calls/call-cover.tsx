import type { ReactNode } from 'react';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallControls } from './call-controls.tsx';
import { CallStrip } from './call-strip.tsx';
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
  const words = phase === 'live' ? 'You are on a call.' : formatCallStatus(snapshot);

  return phase === 'live' || phase === 'reconnecting' || phase === 'ending' ? (
    <CallStrip
      actions={<CallControls session={props.session} />}
      isAnnounced
      label="Call in progress"
      title={phase !== 'ending' && snapshot.isMuted ? `${words} Muted` : words}
    />
  ) : null;
}
