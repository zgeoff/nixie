import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import type { ThreadPanelProps } from '../../system/modules/types.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { CurrentCall } from './current-call.tsx';
import { isCallShown } from './is-call-shown.ts';
import { OtherCall } from './other-call.tsx';
import { RingingCall } from './ringing-call.tsx';
import type { CallSession } from './session/create-call-session.ts';
import { RING_OVER } from './session/describe-start-error.ts';
import { useCallSession } from './session/use-call-session.ts';
import { useCallSnapshot } from './session/use-call-snapshot.ts';
import type { CallsRead } from './types.ts';
import { useThreadLink } from './use-thread-link.ts';

const panel = css({
  display: 'flex',
  flexDirection: 'column',
  flexShrink: '0',
  gap: '2',
  marginInline: 'auto',
  maxHeight: '50dvh',
  maxWidth: '696px',
  minWidth: '0',
  overflowY: 'auto',
  paddingBlock: '1',
  paddingInline: '4',
  width: 'full',
});

// The calls of one thread: the button that calls it, its ring, and the call while it runs.
export function ThreadCalls(props: ThreadPanelProps): ReactNode {
  const threadID = props.threadID;
  const nixie = useNixieClient();
  const search: Record<string, unknown> = useSearch({ strict: false });

  // the ring that a notification led here for
  const linkedRing = typeof search['ring'] === 'string' ? search['ring'] : null;
  const [handledRing, setHandledRing] = useState<string | null>(null);
  const [answeredRing, setAnsweredRing] = useState<string | null>(null);

  // the ring that you declined here, whose outcome stays until you close it
  const [declinedRing, setDeclinedRing] = useState<string | null>(null);

  // the linked ring that a later call of this thread took the place of
  const [replacedRing, setReplacedRing] = useState<string | null>(null);
  const isLinkDone = linkedRing === handledRing || linkedRing === replacedRing;
  const ring = declinedRing ?? (isLinkDone ? null : linkedRing);
  const input = ring === null ? {} : { callID: ring };

  const read = useQuery({
    ...buildOperationQuery(nixie, 'calls.read', input),

    // The ring on show keeps its place while nixie reads about another one.
    placeholderData: keepPreviousData,
  });

  const session = useCallSession();
  const snapshot = useCallSnapshot(session);
  const running = read.data?.call ?? null;

  if (ring !== null && running?.parentThreadID === threadID && running.callID !== ring) {
    setReplacedRing(linkedRing);
    setDeclinedRing(null);
  }

  if (snapshot.phase !== 'idle' && snapshot.parentThreadID === threadID) {
    return (
      <div className={panel}>
        <CurrentCall
          onDismiss={() => {
            // One whose answer failed another way, such as on a blocked microphone, still rings.
            if (snapshot.phase === 'ended' || snapshot.refusal === RING_OVER) {
              setHandledRing(answeredRing ?? linkedRing);
            }

            session.dismiss();
          }}
          session={session}
        />
      </div>
    );
  }

  if (read.isError) {
    return (
      <div className={panel}>
        <p role="alert">
          Your calls did not load. {describeRequestError(read.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void read.refetch();
            }}
            type="button"
          >
            Load it again
          </button>
        </p>
      </div>
    );
  }

  if (read.data === undefined) {
    return null;
  }

  return (
    <div className={panel}>
      <IdleCalls
        {...props}
        handledRing={handledRing}
        onRingAnswer={setAnsweredRing}
        onRingDecline={setDeclinedRing}
        onRingDismiss={(callID) => {
          // The ring that led here is older than one that rang since.
          setReplacedRing(linkedRing);
          setDeclinedRing(null);
          setHandledRing(callID);
        }}
        read={read.data}
        ring={ring}
        session={session}
      />
    </div>
  );
}

interface IdleCallsProps extends ThreadPanelProps {
  readonly read: CallsRead;

  // the ring that a notification led here for or that you declined, or null
  readonly ring: string | null;

  readonly session: CallSession;

  // the ring that you are done with
  readonly handledRing: string | null;

  readonly onRingAnswer: (callID: string) => void;
  readonly onRingDecline: (callID: string) => void;
  readonly onRingDismiss: (callID: string) => void;
}

// What the thread shows while this tab carries no call of it.
function IdleCalls(props: IdleCallsProps): ReactNode {
  const threadID = props.threadID;
  const session = props.session;
  const read = props.read;

  // A ring that you answered too late may still read as ringing.
  const isOver = read.call?.callID === props.handledRing && read.call?.state === 'ringing';
  const running = isOver ? null : read.call;
  const isHere = running?.parentThreadID === threadID;
  const ringing = isHere && running.state === 'ringing' ? running.callID : null;
  const ring = props.ring ?? ringing;

  if (ring !== null) {
    return (
      <RingingCall
        asked={read.asked}
        callID={ring}
        key={ring}
        onAnswer={() => {
          // A call of another thread that ended in this tab makes way for this one.
          props.onRingAnswer(ring);
          session.dismiss();
          void session.answer(ring, threadID);
        }}
        onDecline={() => {
          props.onRingDecline(ring);
        }}
        onDismiss={() => {
          props.onRingDismiss(ring);
        }}
        running={running}
      />
    );
  }

  if (isHere) {
    return <OtherCall call={running} />;
  }

  return <CallButton {...props} read={{ ...read, call: running }} />;
}

// Calls the thread, after it asks who when several agents are in it.
function CallButton(props: IdleCallsProps): ReactNode {
  const session = props.session;
  const read = props.read;
  const agents = props.agents;
  const snapshot = useCallSnapshot(session);
  const linkThread = useThreadLink();
  const [isChoosing, setChoosing] = useState(false);

  // This tab's own call, which nixie may not have told of yet, or one that nixie tells of.
  const busyThreadID = isCallShown(snapshot.phase)
    ? snapshot.parentThreadID
    : (read.call?.parentThreadID ?? null);

  const call = (agentID: string): void => {
    setChoosing(false);

    session.dismiss();
    void session.start({ threadID: props.threadID, agentID });
  };

  const [only] = agents;
  const isUnavailable = busyThreadID !== null || !read.isConnected || only === undefined;

  return (
    <>
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="small"
          icon="call"
          label="Call"
          disabled={isUnavailable}
          {...(agents.length > 1 ? { 'aria-expanded': isChoosing } : {})}
          onClick={() => {
            if (agents.length > 1) {
              setChoosing(!isChoosing);
            } else if (only !== undefined) {
              call(only.agentID);
            }
          }}
        />
        {busyThreadID === null ? null : (
          <p className={pageStyles.muted}>
            A call is running.{' '}
            {linkThread === undefined ? null : (
              <Link className={pageStyles.link} to={linkThread(busyThreadID)}>
                Go to that call
              </Link>
            )}
          </p>
        )}
        {busyThreadID === null && !read.isConnected ? (
          <p className={pageStyles.muted}>
            To call this thread, connect {read.service} in{' '}
            <Link className={pageStyles.link} to="/call-settings">
              Call settings
            </Link>
            .
          </p>
        ) : null}
        {busyThreadID === null && read.isConnected && only === undefined ? (
          <p className={pageStyles.muted}>No agent is in this thread to call.</p>
        ) : null}
      </div>
      {isChoosing && !isUnavailable ? (
        <fieldset className={pageStyles.actions}>
          <legend className={pageStyles.muted}>Who do you want to call?</legend>
          {agents.map((agent) => (
            <button
              className={pageStyles.button}
              key={agent.agentID}
              onClick={() => {
                call(agent.agentID);
              }}
              type="button"
            >
              Call {agent.name}
            </button>
          ))}
        </fieldset>
      ) : null}
    </>
  );
}
