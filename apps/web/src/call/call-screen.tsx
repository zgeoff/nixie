import { ignoreRejection } from '@zgeoff/std';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ApprovalCard } from '../approval/approval-card';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { useNow } from '../device/use-now';
import { css } from '../styled-system/css';
import { CallCaptions } from './call-captions';
import { useCall } from './call-context';
import { CallControls } from './call-controls';
import { DoNotDisturbToggle } from './do-not-disturb-toggle';
import { formatCallEnd } from './format-call-end';
import { formatCallRefusal } from './format-call-refusal';
import { formatCallStatus } from './format-call-status';
import { formatCallTime } from './format-call-time';
import { RingingCall } from './ringing-call';
import { useCallApprovals } from './use-call-approvals';

const layout = css({
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '4',
  paddingInline: '4',
});

const heading = css({ fontSize: 'xl', fontWeight: 'bold' });
const status = css({ fontSize: 'lg', marginBlock: '3' });

const primary = css({
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  cursor: 'pointer',
  paddingBlock: '2',
  paddingInline: '4',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

export interface CallScreenProps {
  // the call that the page's link names as ringing
  readonly ring?: string;
}

// The call screen: start a call or answer one that rings, see its state, time and captions, mute,
// hang up, and approve the proposals that the call made. The call lives above the router, so
// leaving this page keeps it live.
export function CallScreen(props: CallScreenProps): ReactNode {
  const call = useCall();
  const phase = call.snapshot.phase;
  const diagnostics = call.session.getCallLog?.();
  const isHydrated = useIsHydrated();
  const [handledRing, setHandledRing] = useState<string | null>(null);

  const ring =
    phase === 'idle' && props.ring !== undefined && props.ring !== handledRing ? props.ring : null;

  // A ring that was answered, or that is over, is done with. One whose answer failed another way,
  // such as a blocked microphone, still rings, so the answer screen comes back.
  const dismiss = () => {
    if (phase === 'ended' || call.snapshot.refusal === 'ring-over') {
      setHandledRing(props.ring ?? null);
    }

    call.session.dismiss();
  };

  return (
    <main className={layout}>
      <h1 className={heading}>Call</h1>
      <p aria-live="polite" className={status} role="status">
        {call.snapshot.phase === 'live' && call.snapshot.retrySpeech === true
          ? 'Missed that · please repeat'
          : formatCallStatus(call.snapshot)}
      </p>
      {ring === null ? null : (
        <RingingCall
          callID={ring}
          isAnsweredHere={call.session.hasAnswered(ring)}
          onAnswer={() => {
            ignoreRejection(
              call.session.answer(ring),
              'the session shows a failed answer as a refusal',
            );
          }}
          onDismiss={() => {
            setHandledRing(ring);
          }}
        />
      )}
      {phase === 'idle' && ring === null ? (
        <button
          className={primary}
          disabled={!isHydrated}
          name="start-call"
          onClick={() => {
            ignoreRejection(call.session.start(), 'the session shows a failed start as a refusal');
          }}
          type="button"
        >
          Start a call
        </button>
      ) : null}
      {phase === 'refused' && call.snapshot.refusal !== null ? (
        <>
          <p role="alert">{formatCallRefusal(call.snapshot.refusal)}</p>
          <button className={primary} name="try-again" onClick={dismiss} type="button">
            Try again
          </button>
        </>
      ) : null}
      {phase === 'ended' ? (
        <>
          <p>{formatCallEnd(call.snapshot.endedBy)}</p>
          <button className={primary} name="new-call" onClick={dismiss} type="button">
            Start another call
          </button>
        </>
      ) : null}
      {phase === 'connecting' || phase === 'live' || phase === 'reconnecting' ? <LiveCall /> : null}
      {call.snapshot.thread === null ? null : <CallCaptions thread={call.snapshot.thread} />}
      {diagnostics && (phase === 'live' || phase === 'ended') ? (
        <details>
          <summary>Call diagnostics</summary>
          <p>Save timing and volume levels without audio or transcripts.</p>
          {phase === 'live' ? (
            <button type="button" className={primary} onClick={diagnostics.mark}>
              Mark interruption
            </button>
          ) : null}
          <button type="button" className={primary} onClick={diagnostics.write}>
            Save call log
          </button>
        </details>
      ) : null}
      <DoNotDisturbToggle />
    </main>
  );
}

function LiveCall(): ReactNode {
  const call = useCall();
  const nowMs = useNow();
  const startedAtMs = call.snapshot.startedAtMs;

  return (
    <>
      {startedAtMs === null ? null : (
        <p aria-label="Call time">{formatCallTime(nowMs - startedAtMs)}</p>
      )}
      <CallControls />
      <CallCards />
    </>
  );
}

// The cards of the proposals made during the call. They show here, on the carrying device's call
// screen, and the card never holds the call.
function CallCards(): ReactNode {
  const call = useCall();
  const approvals = useCallApprovals(call.snapshot.thread);

  if (approvals.items.length === 0) {
    return null;
  }

  return (
    <section aria-label="Proposals from this call">
      <h2 className={css({ fontSize: 'lg', fontWeight: 'bold', marginTop: '4' })}>
        Waiting for you
      </h2>
      <ul>
        {approvals.items.map((item) => (
          <li key={item.proposal.proposalID}>
            <ApprovalCard defer={approvals.defer} item={item} onRefresh={approvals.refresh} />
          </li>
        ))}
      </ul>
    </section>
  );
}
