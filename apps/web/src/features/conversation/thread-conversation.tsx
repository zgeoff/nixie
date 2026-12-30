import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readAgain } from '../../system/act/read-again.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWorkingLine } from '../../system/live/use-working-line.ts';
import { usePopupThread } from '../../system/questions/use-popup-thread.ts';
import { HeldCallsNotice } from '../../system/shell/held-calls-notice.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import { Composer } from './composer/composer.tsx';
import { ConversationControls } from './controls/conversation-controls.tsx';
import { useInterrupt } from './controls/use-interrupt.ts';
import { ConversationList } from './conversation-list.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';
import { InspectionSwitch } from './inspector/inspection-switch.tsx';
import { ThreadRequestInspection } from './inspector/thread-request-inspection.tsx';
import { isWorking } from './is-working.ts';
import { pickWaitIdentity } from './pick-wait-identity.ts';
import { StartFreshControl } from './start-fresh-control.tsx';
import { toMessageAnchor } from './to-message-anchor.ts';
import { toTimelineMessage } from './to-timeline-message.ts';
import { TurnTroubleNotice } from './turn-trouble-notice.tsx';
import { collectTurnWindows } from './turns/collect-turn-windows.ts';
import { placeSentFiles } from './turns/place-sent-files.ts';
import { placeTurns } from './turns/place-turns.ts';
import { TranscriptSwitch } from './turns/transcript-switch.tsx';
import type { TurnEntry } from './turns/types.ts';
import { useTranscriptSwitch } from './turns/use-transcript-switch.ts';
import { useTurns } from './turns/use-turns.ts';
import type { RetryWait } from './types.ts';
import type { ConversationView } from './use-conversation.ts';
import type { Outbox } from './use-outbox.ts';
import { useTurnRecords } from './use-turn-records.ts';

const layout = css({
  display: 'flex',
  flexDirection: 'column',
  inset: '0',
  position: 'absolute',
});

const composerBar = css({
  borderTopWidth: '1px',
  paddingBlock: '3',
  '& > form': { marginInline: 'auto', maxWidth: '3xl', paddingInline: '4', width: 'full' },
});

const notice = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
});

// Lies over the top of the thread and takes no room, so the message you read stays put when it goes.
const overThread = css({
  height: '0',
  position: 'relative',
  '& > p': { backgroundColor: 'canvas' },
});

export interface ThreadConversationProps {
  readonly linkedMessageID?: string | undefined;
  readonly threadID: string;
  readonly inboxID: string;
  readonly agentLabel?: string | undefined;
  readonly isOrdinary?: boolean;
  readonly isSendDisabled?: boolean | undefined;
  readonly header?: ReactNode;
  readonly conversation: ConversationView;
  readonly outbox: Outbox;
  readonly onEarlierWanted: (wanted: boolean) => void;
  readonly shownWait: RetryWait | null;
}

export function ThreadConversation(props: ThreadConversationProps): ReactNode {
  const queryClient = useQueryClient();
  const linkedMessageID = props.linkedMessageID;
  const conversation = props.conversation;
  const outbox = props.outbox;
  const inboxID = props.inboxID;
  const threadID = props.threadID;
  const transcript = useTranscriptSwitch();
  const records = useTurnRecords(transcript.isOn, conversation.pageStarts, inboxID);
  const actors = useActors();
  const line = useWorkingLine(inboxID);

  const turns = useTurns(
    collectTurnWindows(conversation.pageStarts, conversation.hasEarlier),
    conversation.status === 'ready',
    inboxID,
  );

  const placed = placeSentFiles({
    messages: conversation.messages,
    turns: turns.turns,
    youID: actors.youID,
  });

  const notes = useThreadNotes(
    threadID,
    placed.messages.map((message) => toTimelineMessage(message, actors.youID)),
  );

  const [sends, setSends] = useState(0);
  const [inspectionRevision, setInspectionRevision] = useState(0);
  const shownInboxID = props.isSendDisabled === true ? null : inboxID;

  useShownThread(shownInboxID);
  usePopupThread(threadID);

  const popupInboxID = shownInboxID === threadID ? null : shownInboxID;

  usePopupThread(popupInboxID);

  // Without live updates, only the transcript tells that the turn on the page ended.
  const turnID = conversation.turn?.turnID;

  const hasTurnEnded =
    turnID !== undefined &&
    (records.endedTurnIDs.includes(turnID) ||
      turns.turns.some((stored) => stored.turnID === turnID && stored.endedAtMs !== null));

  const running =
    props.isOrdinary === true
      ? turns.turns.findLast(
          (stored) => stored.endedAtMs === null && !records.endedTurnIDs.includes(stored.turnID),
        )
      : undefined;

  const storedTurn = running === undefined ? null : { turnID: running.turnID, text: '', calls: [] };
  const turn = hasTurnEnded ? storedTurn : (conversation.turn ?? storedTurn);
  const retryWait = hasTurnEnded ? null : props.shownWait;
  const hasTurn = turn !== null || retryWait !== null;
  const interrupt = useInterrupt(turn?.turnID ?? pickWaitIdentity(retryWait), inboxID);

  const lines = placeTurns({
    messages: placed.messages,
    turns: turns.turns,
    actions: turns.actions,
    stops: turns.stops,
    records: records.records,
    showsRecords: transcript.isOn,
    isOrdinary: props.isOrdinary,
    cutTexts: new Map(
      conversation.endedTurns
        .filter((ended) => ended.outcome === 'interrupted' && ended.text !== '')
        .map((ended) => [ended.turnID, ended.text]),
    ),
    youID: actors.youID,
  });

  const isLinkMissing =
    linkedMessageID !== undefined &&
    conversation.status === 'ready' &&
    !conversation.hasEarlier &&
    !conversation.messages.some((message) => message.messageID === linkedMessageID);

  const working = isWorking({
    messages: conversation.messages,
    turn,
    endedTurns: conversation.endedTurns,
    hasPendingSend: outbox.entries.some((entry) => entry.state === 'sending'),
    sentMessageID: outbox.sentMessageID,
    youID: actors.youID,
  });

  // The page reads what a press changed itself, because the live updates may be away.
  const readFreshStart = async (): Promise<void> => {
    await Promise.all([
      conversation.onReadOn(),
      readAgain(queryClient, buildOperationKey('agent.transcript')),
    ]);
  };

  // The composer and the unsent messages stay while the conversation loads or fails to, so a
  // slow or lost connection never hides words the owner has not sent.
  const transcriptSwitch = (
    <TranscriptSwitch
      isOn={transcript.isOn}
      onChange={(isOn) => {
        transcript.setOn(isOn);

        if (isOn) {
          void readAgain(queryClient, buildOperationKey('agent.transcript'));
        }
      }}
    />
  );

  const switches = (
    <>
      <InspectionSwitch />
      {transcriptSwitch}
    </>
  );

  const content = (
    <main className={layout}>
      {props.header}
      {threadID === CONVERSATION_THREAD_ID ? (
        <StartFreshControl
          hasTurn={hasTurn}
          isOrdinary={props.isOrdinary}
          messages={conversation.messages}
          onStarted={readFreshStart}
        >
          {switches}
        </StartFreshControl>
      ) : (
        <div className={notice}>{switches}</div>
      )}
      {threadID === CONVERSATION_THREAD_ID ? (
        <ConversationControls hasTurn={hasTurn} isOrdinary={props.isOrdinary} />
      ) : null}
      {conversation.status === 'pending' ? (
        <p className={notice} role="status">
          Loading the conversation…
        </p>
      ) : null}
      {conversation.status === 'failed' ? (
        <p className={notice} role="alert">
          The conversation did not load.{' '}
          <button onClick={conversation.onReloadRetry} type="button">
            Load it again
          </button>
        </p>
      ) : null}
      {conversation.isLiveUnavailable ? (
        <p className={notice} role="status">
          Live updates unavailable. nixie reads the conversation again each minute.
        </p>
      ) : null}
      {conversation.isEarlierFailed ? (
        <p className={notice} role="alert">
          The earlier messages did not load.{' '}
          <button onClick={conversation.onEarlierRetry} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {isLinkMissing ? (
        <p className={notice} role="status">
          The message that this link names isn’t in the conversation.
        </p>
      ) : null}
      {turns.isFailed ? (
        <p className={notice} role="alert">
          What nixie did in some turns did not load.{' '}
          <button onClick={turns.retry} type="button">
            Load it again
          </button>
        </p>
      ) : null}
      {notes.isFailed ? (
        <p className={notice} role="alert">
          Some changes nixie made did not load.{' '}
          <button onClick={notes.retry} type="button">
            Load them again
          </button>
        </p>
      ) : null}
      {conversation.isEarlierLoading ? (
        <div className={overThread}>
          <p className={notice} role="status">
            Loading earlier messages…
          </p>
        </div>
      ) : null}
      <ConversationScroller
        anchor={linkedMessageID === undefined ? undefined : toMessageAnchor(linkedMessageID)}
        arrivals={conversation.messages.length + outbox.entries.length + (turn?.text.length ?? 0)}
        onEarlierWanted={props.onEarlierWanted}
        sends={sends}
        startKey={conversation.messages[0]?.messageID}
      >
        {conversation.status === 'ready' &&
        conversation.messages.length === 0 &&
        outbox.entries.length === 0 ? (
          <p className={notice}>No messages yet. Write to nixie below.</p>
        ) : null}
        <ConversationList
          agentLabel={props.agentLabel}
          actors={actors}
          entries={outbox.entries}
          filesAfter={placed.filesAfter}
          isOrdinary={props.isOrdinary}
          isWorking={working}
          line={retryWait === null ? line : null}
          lines={conversation.hasEarlier ? dropEarliest(lines) : lines}
          messages={placed.messages}
          onDiscard={outbox.discard}
          onForgotten={(messageID) => {
            setInspectionRevision((revision) => revision + 1);

            conversation.onForgotten(messageID);
            outbox.lookAgain(messageID);
          }}
          onSend={outbox.send}
          renderNotesAfter={notes.renderAfter}
          threadID={inboxID}
          previews={
            conversation.turn !== null &&
            conversation.turn.text.trim() !== '' &&
            (!hasTurnEnded || conversation.turn.messageID !== undefined)
              ? [...conversation.replies, conversation.turn]
              : conversation.replies
          }
        />
      </ConversationScroller>
      <TurnTroubleNotice
        canRetry={threadID === CONVERSATION_THREAD_ID}
        isOrdinary={props.isOrdinary}
        retryWait={retryWait}
        trouble={records.trouble}
      />
      <HeldCallsNotice />
      <PressWait press={interrupt.press} />
      {interrupt.error === null ? null : (
        <p className={notice} role="alert">
          {describePressError('The interrupt did not finish.', interrupt.error)}
        </p>
      )}
      <div className={composerBar}>
        <Composer
          draft={outbox.draft}
          isOrdinary={props.isOrdinary}
          isSendDisabled={props.isSendDisabled}
          onDraftChange={outbox.updateDraft}
          onSend={(message) => {
            setSends(sends + 1);

            outbox.add(message);
          }}
          onInterrupt={hasTurn ? interrupt.interrupt : undefined}
        />
      </div>
    </main>
  );

  return (
    <ThreadRequestInspection
      agentLabel={props.agentLabel}
      messages={conversation.messages}
      revision={inspectionRevision}
      threadID={threadID}
      turns={turns.turns}
    >
      {content}
    </ThreadRequestInspection>
  );
}

// What came before the first message shown stands among the earlier ones, once they load.
function dropEarliest(
  lines: ReadonlyMap<string | null, readonly TurnEntry[]>,
): ReadonlyMap<string | null, readonly TurnEntry[]> {
  return new Map([...lines].filter(([messageID]) => messageID !== null));
}
