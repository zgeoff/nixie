import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { formatCallEnd } from './format-call-end.ts';
import { formatRingOver } from './format-ring-over.ts';
import type { AskedCall, RunningCall } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface RingingCallProps {
  readonly callID: string;

  // how the call with that ID stands, or null when nixie knows none
  readonly asked: AskedCall | null;

  // the call that runs now, or null for none
  readonly running: RunningCall | null;

  readonly onAnswer: () => void;
  readonly onDecline: () => void;

  // You are done with this ring, and want the plain page back.
  readonly onDismiss: () => void;
}

// The answer screen of a call that nixie started.
export function RingingCall(props: RingingCallProps): ReactNode {
  const running = props.running;
  const isRunning = running?.callID === props.callID;

  // Until the call connects, a tab of this browser may answer it again.
  const isWaitingHere = running?.state === 'connecting' && running.isHere;
  const ring = useCallsChange('calls.decline', props.callID);
  const answered = useCallsChange('calls.hang-up', props.callID);

  // An answered call is no ring to decline, so it is hung up.
  const decline = isWaitingHere || !answered.change.isIdle ? answered : ring;
  const change = decline.change;

  if (change.isSuccess) {
    return (
      <RingOver
        onDismiss={props.onDismiss}
        text={
          change.data.endedBy === 'declined'
            ? 'You declined the call.'
            : formatCallEnd(change.data.endedBy)
        }
      />
    );
  }

  if (!isRunning) {
    return <RingOver onDismiss={props.onDismiss} text={formatRingOver(props.asked)} />;
  }

  if (running.state !== 'ringing' && !isWaitingHere) {
    return <RingOver onDismiss={props.onDismiss} text="Another device answered this call." />;
  }

  return (
    <section aria-label="Incoming call" className={pageStyles.stack}>
      <p>
        {isWaitingHere
          ? 'The call did not connect. Answer again to connect it.'
          : 'nixie is calling you.'}
      </p>
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          icon="call"
          label="Answer"
          disabled={change.isPending}
          onClick={props.onAnswer}
        />
        <Pressable
          kind="pink"
          size="medium"
          label="Decline"
          disabled={change.isPending}
          onClick={() => {
            props.onDecline();
            change.mutate({ callID: props.callID });
          }}
        />
      </div>
      <PressWait press={decline.press} />
      {change.isError ? <p role="alert">The call was not declined. Try again.</p> : null}
    </section>
  );
}

interface RingOverProps {
  readonly text: string;
  readonly onDismiss: () => void;
}

function RingOver(props: RingOverProps): ReactNode {
  return (
    <section aria-label="Ring over" className={pageStyles.stack}>
      <p>{props.text}</p>
      <button className={pageStyles.button} onClick={props.onDismiss} type="button">
        Close
      </button>
    </section>
  );
}
