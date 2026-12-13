import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { useLiveConnection } from '../live/use-live-connection';
import { css } from '../styled-system/css';
import { useNixieClient } from '../utils/use-nixie-client';
import { formatCallEnd } from './format-call-end';
import { isCallError } from './is-call-error';
import { startCallTone } from './start-call-tone';

export interface RingingCallProps {
  readonly callID: string;
  readonly onAnswer: () => void;

  // this device sent an answer for the call, so a call that waits to connect waits for this device
  readonly isAnsweredHere: boolean;

  // the user is done with this ring and wants the plain call screen back
  readonly onDismiss: () => void;
}

const button = css({
  borderColor: 'borderStrong',
  borderRadius: 'md',
  borderWidth: '1px',
  cursor: 'pointer',
  paddingBlock: '2',
  paddingInline: '4',
  _disabled: { cursor: 'default', opacity: 0.5 },
});

const row = css({ display: 'flex', gap: '3' });

// The answer screen of a call that nixie started. It reads the call again when the server says a
// call changed, so a ring that another device answered, or that ended, stops ringing here.
export function RingingCall(props: RingingCallProps): ReactNode {
  const nixie = useNixieClient();
  const isHydrated = useIsHydrated();

  useLiveConnection();

  const view = useQuery({
    ...nixie.queryUtils.calls.get.queryOptions({ input: { callID: props.callID } }),
    retry: (_count, error) => !isCallError(error, ['CALL_NOT_FOUND']),
  });

  const decline = useMutation({
    mutationFn: () =>
      nixie.client.calls.hangUp({ callID: props.callID, clientActionID: crypto.randomUUID() }),
  });

  const ringing =
    view.data?.state === 'ringing' && !decline.isPending && !decline.data && !view.error;

  useEffect(() => {
    if (
      !ringing ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted' ||
      !navigator.serviceWorker
    ) {
      return;
    }

    let ended = false;
    let stop: (() => void) | undefined;

    const ring = async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration('/service-worker.js');
        const subscription = await registration?.pushManager.getSubscription();

        if (subscription && !ended) {
          stop = startCallTone('incoming');
        }
      } catch {
        // Leave a visual ring available if the browser blocks notification access.
      }
    };

    void ring();

    return () => {
      ended = true;
      stop?.();
    };
  }, [ringing]);

  if (decline.data !== undefined) {
    return (
      <RingOver
        onDismiss={props.onDismiss}
        text={
          decline.data.endedBy === 'declined'
            ? 'You declined the call.'
            : formatCallEnd(decline.data.endedBy)
        }
      />
    );
  }

  if (view.error !== null) {
    return <RingOver onDismiss={props.onDismiss} text="This call is no longer ringing." />;
  }

  if (view.data === undefined) {
    return <p>Looking for the call…</p>;
  }

  // A call that this device answered ends as `you` when its connect fails, because the device then
  // hangs it up. The person never pressed Hang up, so the screen leaves out "You hung up."
  if (view.data.state === 'ended') {
    return (
      <RingOver
        onDismiss={props.onDismiss}
        text={
          props.isAnsweredHere && view.data.endedBy === 'you'
            ? 'The call did not connect, and it has ended.'
            : formatCallEnd(view.data.endedBy)
        }
      />
    );
  }

  const isWaitingHere = view.data.state === 'connecting' && props.isAnsweredHere;

  if (view.data.state !== 'ringing' && !isWaitingHere) {
    return <RingOver onDismiss={props.onDismiss} text="Another device answered this call." />;
  }

  return (
    <section aria-label="Incoming call">
      <p className={css({ fontSize: 'lg', marginBlock: '3' })}>
        {isWaitingHere
          ? 'The call did not connect. Answer again to connect it.'
          : 'nixie is calling you.'}
      </p>
      <div className={row}>
        <button
          className={button}
          disabled={!isHydrated || decline.isPending}
          name="answer-call"
          onClick={props.onAnswer}
          type="button"
        >
          Answer
        </button>
        <button
          className={button}
          disabled={!isHydrated || decline.isPending}
          name="decline-call"
          onClick={() => {
            decline.mutate();
          }}
          type="button"
        >
          Decline
        </button>
      </div>
      {decline.error === null ? null : <p role="alert">The call was not declined. Try again.</p>}
    </section>
  );
}

interface RingOverProps {
  readonly text: string;
  readonly onDismiss: () => void;
}

function RingOver(props: RingOverProps): ReactNode {
  return (
    <>
      <p>{props.text}</p>
      <button className={button} name="dismiss-ring" onClick={props.onDismiss} type="button">
        Start a call instead
      </button>
    </>
  );
}
