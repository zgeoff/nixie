import type { ReactNode } from 'react';
import { useState } from 'react';
import { P, match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CallControls } from './call-controls.tsx';
import { CallDiagnostics } from './call-diagnostics.tsx';
import { CallTime } from './call-time.tsx';
import { CallWords } from './call-words.tsx';
import { formatCallEnd } from './format-call-end.ts';
import { formatCallStatus } from './format-call-status.ts';
import { isCallShown } from './is-call-shown.ts';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

export interface CurrentCallProps {
  readonly session: CallSession;
  readonly onDismiss: () => void;
}

const status = css({ textStyle: 'listTitle', _phone: { textStyle: 'listTitlePhone' } });

// The call of this tab: what it does, the way out of it, and its words once you ask for them.
export function CurrentCall(props: CurrentCallProps): ReactNode {
  const session = props.session;
  const snapshot = useCallSnapshot(session);
  const phase = snapshot.phase;
  const log = snapshot.log;

  return (
    <section aria-label="Call" className={pageStyles.stack}>
      <p className={status} role="status">
        {formatCallStatus(snapshot)}
      </p>
      {match(phase)
        .with(P.union('asking', 'starting'), () => (
          <button
            className={pageStyles.button}
            onClick={() => {
              void session.hangUp();
            }}
            type="button"
          >
            Hang up
          </button>
        ))
        .with('refused', () => (
          <>
            <p role="alert">{snapshot.refusal}</p>
            <button className={pageStyles.button} onClick={props.onDismiss} type="button">
              Try again
            </button>
          </>
        ))
        .with('ended', () => (
          <>
            <p>{formatCallEnd(snapshot.endedBy)}</p>
            <button className={pageStyles.button} onClick={props.onDismiss} type="button">
              Start another call
            </button>
          </>
        ))
        .with('idle', () => null)
        .with(P.union('connecting', 'live', 'reconnecting', 'ending'), () => (
          <>
            {snapshot.startedAtMs === null ? null : (
              <p aria-label="Call time" role="timer">
                <CallTime startedAtMs={snapshot.startedAtMs} />
              </p>
            )}
            <CallControls session={session} />
          </>
        ))
        .exhaustive()}
      {snapshot.threadID === null ? null : (
        <ClosedWords isNewestFirst={isCallShown(phase)} threadID={snapshot.threadID} />
      )}
      {log === null || phase === 'refused' ? null : (
        <CallDiagnostics isLive={phase === 'live'} log={log} />
      )}
    </section>
  );
}

interface ClosedWordsProps {
  readonly threadID: string;
  readonly isNewestFirst: boolean;
}

function ClosedWords(props: ClosedWordsProps): ReactNode {
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <button
        aria-expanded={isOpen}
        className={pageStyles.button}
        onClick={() => {
          setOpen(!isOpen);
        }}
        type="button"
      >
        {isOpen ? 'Hide the words' : 'Show the words'}
      </button>
      {isOpen ? <CallWords isNewestFirst={props.isNewestFirst} threadID={props.threadID} /> : null}
    </>
  );
}
