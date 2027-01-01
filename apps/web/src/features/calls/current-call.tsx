import type { ReactNode } from 'react';
import { useState } from 'react';
import { P, match } from 'ts-pattern';
import { css } from '../../styled-system/css';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CallControls } from './call-controls.tsx';
import { CallDiagnostics } from './call-diagnostics.tsx';
import { CallStatus } from './call-status.tsx';
import { CallWords } from './call-words.tsx';
import { formatCallEnd } from './format-call-end.ts';
import { isCallShown } from './is-call-shown.ts';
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

// The call of this tab: what it does, the way out of it, and its words once you ask for them.
export function CurrentCall(props: CurrentCallProps): ReactNode {
  const session = props.session;
  const snapshot = useCallSnapshot(session);
  const phase = snapshot.phase;
  const log = snapshot.log;
  const [showWords, setShowWords] = useState(false);
  const isOngoing = isCallShown(phase);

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
      <div className={pageStyles.actions}>
        {snapshot.threadID === null ? null : (
          <Pressable
            kind={showWords ? 'sky' : 'plain'}
            size="small"
            label={showWords ? 'Hide the words' : 'Show the words'}
            aria-expanded={showWords}
            onClick={() => {
              setShowWords(!showWords);
            }}
          />
        )}
        {log === null || phase === 'refused' ? null : (
          <CallDiagnostics isLive={phase === 'live'} log={log} />
        )}
      </div>
      {showWords && snapshot.threadID !== null ? (
        <div
          className={css({
            display: 'flex',
            maxHeight: '25dvh',
            overflowY: 'auto',
            scrollbarWidth: 'thin',
            paddingInline: '1',
            '&[data-live]': { flexDirection: 'column-reverse' },
            '& > section': { flexShrink: '0', width: 'full' },
          })}
          data-live={isOngoing || undefined}
        >
          <CallWords
            hasEnded={phase === 'ended' || phase === 'refused'}
            agentName={props.agentName}
            isNewestFirst={isOngoing}
            threadID={snapshot.threadID}
          />
        </div>
      ) : null}
    </section>
  );
}
