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

  return (
    <CodingConfirmation
      groupLabel="Stop this session"
      keepLabel="Keep it going"
      label="Stop"
      question={
        session.how === 'joined'
          ? 'Stop following this session? nixie only lets it go, and it keeps running.'
          : 'Stop this session? This also stops it in the coding service.'
      }
    >
      {(onDone) => (
        <CodingPressButton
          failure="The session did not stop."
          input={{ codingID: session.codingID }}
          label={session.how === 'joined' ? 'Let it go' : 'Stop the session'}
          onDone={onDone}
          operation="coding.stop"
          shown={session}
          shownBy="coding.open"
        />
      )}
    </CodingConfirmation>
  );
}

function CloseButton(props: SessionControlsProps): ReactNode {
  const session = props.session;

  if (session.isClosed || session.how === 'found' || session.state === 'failed') {
    return null;
  }

  return (
    <CodingPressButton
      failure="The session did not close."
      input={{ codingID: session.codingID }}
      label="Close"
      operation="coding.close"
      shown={session}
      shownBy="coding.open"
    />
  );
}
