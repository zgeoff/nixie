import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CallControls } from './call-controls.tsx';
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
  const phase = useCallSnapshot(props.session).phase;

  return phase === 'live' || phase === 'ending' ? (
    <section aria-label="Call in progress" className={pageStyles.stack}>
      <p>You are on a call.</p>
      <CallControls session={props.session} />
    </section>
  ) : null;
}
