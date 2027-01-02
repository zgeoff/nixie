import type { ReactNode } from 'react';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CodingConfirmation } from './coding-confirmation.tsx';
import { CodingPressButton } from './coding-press-button.tsx';
import { CODING_SUBJECT_TYPE } from './constants.ts';
import type { OpenSession } from './types.ts';

export interface SessionControlsProps {
  readonly session: OpenSession;
}

// The buttons of a session: pause or resume it and stop it while nixie follows it, and close it after.
export function SessionControls(props: SessionControlsProps): ReactNode {
  const session = props.session;
  const isOpen = session.isFollowed || session.state === 'starting';

  return isOpen ? (
    <div className={pageStyles.actions}>
      <PauseButton session={session} />
      <StopButton session={session} />
    </div>
  ) : (
    <CloseButton session={session} />
  );
}

function PauseButton(props: SessionControlsProps): ReactNode {
  const session = props.session;
  const only = { type: CODING_SUBJECT_TYPE, id: session.codingID };

  return session.isPaused ? (
    <CodingPressButton
      failure="The session did not resume."
      input={{ only }}
      key="resume"
      label="Resume"
      operation="kernel.resume"
      shown={session}
      shownBy="coding.open"
    />
  ) : (
    <CodingPressButton
      failure="The session did not pause."
      input={{ only }}
      key="pause"
      label="Pause"
      operation="kernel.pause"
      shown={session}
      shownBy="coding.open"
    />
  );
}

function StopButton(props: SessionControlsProps): ReactNode {
  const session = props.session;
  const joined = session.how === 'joined';

  return (
    <CodingConfirmation
      heading={joined ? 'Stop following this session?' : 'Stop this session?'}
      keepLabel={joined ? 'Keep following' : 'Keep it going'}
      label={joined ? 'Stop following' : 'Stop'}
      question={
        joined
          ? 'The session keeps running in the coding service. You’ll stop receiving updates here.'
          : 'This also stops the session in the coding service.'
      }
      failure="The session did not stop."
      input={{ codingID: session.codingID }}
      confirmLabel={joined ? 'Stop following' : 'Stop the session'}
      operation="coding.stop"
      shown={session}
      shownBy="coding.open"
    />
  );
}

function CloseButton(props: SessionControlsProps): ReactNode {
  const session = props.session;

  if (session.isClosed || session.how === 'found' || session.state === 'failed') {
    return null;
  }

  return (
    <CodingConfirmation
      heading="Remove this session from the list?"
      confirmLabel="Remove"
      keepLabel="Keep"
      question="The session history stays available at this address."
      failure="The session did not close."
      input={{ codingID: session.codingID }}
      label="Remove from list"
      operation="coding.close"
      shown={session}
      shownBy="coding.open"
    />
  );
}
