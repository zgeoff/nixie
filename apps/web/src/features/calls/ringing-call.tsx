import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describeCallError } from '../../system/errors/describe-call-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatCallEnd } from './format-call-end.ts';
import type { RunningCall } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface RingingCallProps {
  readonly callID: string;

  // the call that runs now, or null for none
  readonly running: RunningCall | null;

  // This tab answered the ring, so a call that ends as hung up is one that did not connect.
  readonly isAnsweredHere: boolean;
  readonly onAnswer: () => void;

  // You are done with this ring, and want the plain page back.
  readonly onDismiss: () => void;
}

// The answer screen of a call that nixie started.
export function RingingCall(props: RingingCallProps): ReactNode {
  const running = props.running;
  const decline = useCallsChange('calls.decline', props.callID);
  const change = decline.change;
  const isRunning = running?.callID === props.callID;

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
    return <EndedRing {...props} />;
  }

  // Until the call connects, a tab of this browser may answer it again.
  const isWaitingHere = running.state === 'connecting' && running.isHere;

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
        <button
          className={pageStyles.button}
          disabled={change.isPending}
          onClick={props.onAnswer}
          type="button"
        >
          Answer
        </button>
        {isWaitingHere ? null : (
          <button
            className={pageStyles.button}
            disabled={change.isPending}
            onClick={() => {
              change.mutate({ callID: props.callID });
            }}
            type="button"
          >
            Decline
          </button>
        )}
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
        Start a call instead
      </button>
    </section>
  );
}

function EndedRing(props: RingingCallProps): ReactNode {
  const nixie = useNixieClient();
  const listed = useQuery(buildOperationQuery(nixie, 'calls.list', { callID: props.callID }));

  if (listed.isPending) {
    return <p className={pageStyles.muted}>Looking for the call…</p>;
  }

  if (listed.isError) {
    return <p role="alert">The call did not load. {describeCallError(listed.error)}</p>;
  }

  const [call] = listed.data.calls;

  if (call === undefined) {
    return <RingOver onDismiss={props.onDismiss} text="This call is no longer ringing." />;
  }

  return (
    <RingOver
      onDismiss={props.onDismiss}
      text={
        props.isAnsweredHere && call.endedBy === 'you'
          ? 'The call did not connect, and it has ended.'
          : formatCallEnd(call.endedBy)
      }
    />
  );
}
