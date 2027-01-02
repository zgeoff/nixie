import { Inline, Pressable, errorWordsStyles } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { P, match } from 'ts-pattern';
import { PressLink } from '../../system/links/press-link.ts';
import { CallControls } from './call-controls.tsx';
import { CallDiagnostics } from './call-diagnostics.tsx';
import { CallStatus } from './call-status.tsx';
import { formatCallEnd } from './format-call-end.ts';
import type { CallSession } from './session/create-call-session.ts';
import { RING_OVER } from './session/describe-start-error.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';

interface CurrentCallProps {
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
              <p className={errorWordsStyles} role="alert">
                {snapshot.refusal}
              </p>
              <Inline>
                {snapshot.refusal === RING_OVER ? null : (
                  <Pressable
                    size="medium"
                    kind="plain"
                    label="Try again"
                    onClick={() => {
                      void session.retry();
                    }}
                  />
                )}
                <Pressable size="medium" kind="plain" label="Close" onClick={props.onDismiss} />
              </Inline>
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
      <Inline>
        {callID === null || snapshot.threadID === null ? null : (
          <PressLink
            kind="plain"
            label="Transcript"
            params={{ callID }}
            size="small"
            to="/call-transcript/$callID"
          />
        )}
        {log === null || phase === 'refused' ? null : (
          <CallDiagnostics isLive={phase === 'live'} log={log} />
        )}
      </Inline>
    </section>
  );
}
