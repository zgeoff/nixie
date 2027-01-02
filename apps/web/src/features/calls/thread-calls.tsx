import { Inline, Pressable, ReadFailure, subscribeToDismissal } from '@heynixie/design-system';
import { css, cx } from '@heynixie/design-system/css';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearch } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { InlineLink } from '../../system/links/inline-link.ts';
import type { ThreadPanelProps } from '../../system/modules/types.ts';
import { barPopoverStyles } from '../../system/shell/bar-popover-styles.ts';
import { usePanelRoom } from '../../system/shell/use-panel-room.ts';
import { useKeptFocus } from '../../system/utils/use-kept-focus.ts';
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

// A row of its own under the thread's top bar, for a ring or a call.
const row = css({
  flexBasis: 'full',
  maxHeight: '50dvh',
  minWidth: '0',
  order: '1',
  overflowY: 'auto',
  overflowWrap: 'anywhere',
  backgroundColor: 'bg.waiting',
  borderRadius: 'panel',
  padding: '3',
  scrollbarWidth: 'thin',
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
  const callRow = useRef<HTMLDivElement>(null);

  useKeptFocus(callRow);

  if (ring !== null && running?.parentThreadID === threadID && running.callID !== ring) {
    setReplacedRing(linkedRing);
    setDeclinedRing(null);
  }

  if (snapshot.phase !== 'idle' && snapshot.parentThreadID === threadID) {
    return (
      <div className={row} ref={callRow}>
        <CurrentCall
          agentName={props.agents.find((agent) => agent.agentID === snapshot.agentID)?.name}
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

  return (
    <IdleCalls
      {...props}
      handledRing={handledRing}
      onReload={() => {
        void read.refetch();
      }}
      onRingAnswer={setAnsweredRing}
      onRingDecline={setDeclinedRing}
      onRingDismiss={(callID) => {
        // The ring that led here is older than one that rang since.
        setReplacedRing(linkedRing);
        setDeclinedRing(null);
        setHandledRing(callID);
      }}
      read={read.data}
      readError={read.error}
      ring={ring}
      session={session}
    />
  );
}

interface IdleCallsProps extends ThreadPanelProps {
  // undefined until it loads
  readonly read: CallsRead | undefined;

  // why the calls did not load, or null
  readonly readError: Error | null;
  readonly onReload: () => void;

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

  if (read === undefined || props.readError !== null) {
    return <CallButton {...props} running={null} />;
  }

  // A ring that you answered too late may still read as ringing.
  const isOver = read.call?.callID === props.handledRing && read.call?.state === 'ringing';
  const running = isOver ? null : read.call;
  const isHere = running?.parentThreadID === threadID;
  const ringing = isHere && running.state === 'ringing' ? running.callID : null;
  const ring = props.ring ?? ringing;
  const agentName = props.agents.find((agent) => agent.agentID === running?.agentID)?.name;

  if (ring !== null) {
    const agentID = running?.callID === ring ? running.agentID : null;

    return (
      <div className={row}>
        <RingingCall
          agentName={agentName}
          asked={read.asked}
          callID={ring}
          key={ring}
          onAnswer={() => {
            // A call of another thread that ended in this tab makes way for this one.
            props.onRingAnswer(ring);
            session.dismiss();
            void session.answer(ring, threadID, agentID);
          }}
          onDecline={() => {
            props.onRingDecline(ring);
          }}
          onDismiss={() => {
            props.onRingDismiss(ring);
          }}
          running={running}
        />
      </div>
    );
  }

  if (isHere) {
    return (
      <div className={row}>
        <OtherCall call={running} agentName={agentName} />
      </div>
    );
  }

  return <CallButton {...props} running={running} />;
}

interface CallButtonProps extends IdleCallsProps {
  // the call that runs now, or null for none
  readonly running: CallsRead['call'];
}

const note = css({ paddingInline: '4' });

// Calls the thread. It opens a note first when you have to pick an agent, or when nobody can be
// called now.
function CallButton(props: CallButtonProps): ReactNode {
  const session = props.session;
  const snapshot = useCallSnapshot(session);
  const [isOpen, setOpen] = useState(false);
  const noteID = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const picker = useRef<HTMLDivElement>(null);

  // This tab's own call, which nixie may not have told of yet, or one that nixie tells of.
  const busyThreadID = isCallShown(snapshot.phase)
    ? snapshot.parentThreadID
    : (props.running?.parentThreadID ?? null);

  const [only, ...others] = props.agents;

  const canCall =
    props.readError === null && props.read?.isConnected === true && busyThreadID === null;

  const call = (agentID: string): void => {
    setOpen(false);

    session.dismiss();
    void session.start({ threadID: props.threadID, agentID });
  };

  const callsAtOnce = canCall && only !== undefined && others.length === 0;

  usePanelRoom(picker, isOpen && !callsAtOnce);

  useEffect(() => {
    const visible = isOpen && !callsAtOnce ? picker.current : null;

    return subscribeToDismissal(
      visible,
      () => {
        setOpen(false);
      },
      trigger.current,
    );
  }, [isOpen, callsAtOnce]);

  return (
    <>
      <Pressable
        ref={trigger}
        kind="plain"
        size="small"
        shape="round"
        icon="call"
        aria-label="Call"
        disabled={props.read === undefined && props.readError === null}
        {...(callsAtOnce ? {} : { 'aria-controls': noteID, 'aria-expanded': isOpen })}
        onClick={() => {
          if (callsAtOnce) {
            call(only.agentID);
          } else {
            setOpen(!isOpen);
          }
        }}
      />
      {isOpen && !callsAtOnce ? (
        <div ref={picker} className={cx(barPopoverStyles, note)} id={noteID}>
          <CallNote {...props} busyThreadID={busyThreadID} onCall={call} />
        </div>
      ) : null}
    </>
  );
}

interface CallNoteProps extends CallButtonProps {
  // the thread of the call that runs now, or null for none
  readonly busyThreadID: string | null;
  readonly onCall: (agentID: string) => void;
}

// Who you can call, or why you can't call now.
function CallNote(props: CallNoteProps): ReactNode {
  const read = props.read;
  const linkThread = useThreadLink();

  if (props.readError !== null || read === undefined) {
    return (
      <ReadFailure onRetry={props.onReload} reason={describeRequestError(props.readError)}>
        Your calls did not load.
      </ReadFailure>
    );
  }

  if (props.busyThreadID !== null) {
    return (
      <p>
        A call is running.{' '}
        {linkThread === undefined ? null : (
          <InlineLink to={linkThread(props.busyThreadID)}>Go to that call</InlineLink>
        )}
      </p>
    );
  }

  if (!read.isConnected) {
    return (
      <p>
        {read.unavailable?.message ?? 'Choose an account and allow live speech.'}{' '}
        <InlineLink to="/call-settings">Call settings</InlineLink>
      </p>
    );
  }

  if (props.agents.length === 0) {
    return <p>No agent is in this thread to call.</p>;
  }

  return (
    <fieldset>
      <legend className={css({ color: 'text.muted', marginBottom: '2', textStyle: 'note' })}>
        Who do you want to call?
      </legend>
      <Inline>
        {props.agents.map((agent) => (
          <Pressable
            key={agent.agentID}
            kind="plain"
            label={`Call ${agent.name}`}
            onClick={() => {
              props.onCall(agent.agentID);
            }}
            size="medium"
          />
        ))}
      </Inline>
    </fieldset>
  );
}
