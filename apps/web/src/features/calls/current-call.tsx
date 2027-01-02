import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { focusRingStyles } from '../../system/design/focus-ring/focus-ring-styles.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { CallControls } from './call-controls.tsx';
import { CallDiagnostics } from './call-diagnostics.tsx';
import { CallStatus } from './call-status.tsx';
import { formatCallEnd } from './format-call-end.ts';
import type { CallSession } from './session/create-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

export interface CurrentCallProps {
  readonly agentName: string | undefined;
  readonly session: CallSession;
  readonly onDismiss: () => void;
}

const controls = css({
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  flexWrap: 'wrap',
  gap: '2',
  '@media (min-height: 32rem)': { position: 'sticky', top: '0' },
  backgroundColor: 'bg.waiting',
  zIndex: '1',
  paddingBlock: '1',
});

export function CurrentCall(props: CurrentCallProps): ReactNode {
  const session = props.session;
  const snapshot = useCallSnapshot(session);
  const phase = snapshot.phase;
  const log = snapshot.log;
  const callID = snapshot.callID;

  return (
    <section
      aria-label="Call"
      className={css({ display: 'grid', gridTemplateColumns: 'minmax(0,1fr)', gap: '1' })}
    >
      <div className={controls}>
        <CallStatus agentName={props.agentName} snapshot={snapshot} />
        {match(phase)
          .with(P.union('asking', 'starting'), () => (
            <Pressable
              size="medium"
              kind="plain"
              label="Hang up"
              onClick={() => {
                void session.hangUp();
              }}
            />
          ))
          .with('refused', () => (
            <>
              <p role="alert">{snapshot.refusal}</p>
              <Pressable size="medium" kind="plain" label="Try again" onClick={props.onDismiss} />
            </>
          ))
          .with('ended', () => (
            <>
              <p>{formatCallEnd(snapshot.endedBy)}</p>
              <Pressable size="medium" kind="plain" label="Close" onClick={props.onDismiss} />
            </>
          ))
          .with('idle', () => null)
          .with(P.union('connecting', 'live', 'reconnecting', 'ending'), () => (
            <CallControls session={session} />
          ))
          .exhaustive()}
      </div>
      <div
        className={css({
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          columnGap: '3',
          '& > a': {
            display: 'inline-flex',
            alignItems: 'center',
            gap: '2',
            minHeight: '44px',
            textStyle: 'noteStrong',
            borderRadius: 'panelField',
            _hover: { textDecoration: 'underline' },
            _after: {
              content: '""',
              width: '7px',
              height: '7px',
              borderInlineEndWidth: '2px',
              borderBlockStartWidth: '2px',
              transform: 'rotate(45deg)',
            },
          },
        })}
      >
        {callID === null || snapshot.threadID === null ? null : (
          <Link className={focusRingStyles} to="/call-transcript/$callID" params={{ callID }}>
            Transcript
          </Link>
        )}
        {log === null || phase === 'refused' ? null : (
          <CallDiagnostics isLive={phase === 'live'} log={log} />
        )}
      </div>
    </section>
  );
}
