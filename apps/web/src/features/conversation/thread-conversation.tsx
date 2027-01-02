import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readAgain } from '../../system/act/read-again.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWorkingLine } from '../../system/live/use-working-line.ts';
import { usePopupThread } from '../../system/questions/use-popup-thread.ts';
import { HeldCallsNotice } from '../../system/shell/held-calls-notice.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import type { InboxID } from '../../system/types.ts';
import { collectTurnReply } from './collect-turn-reply.ts';
import { Composer } from './composer/composer.tsx';
import type { Draft } from './composer/types.ts';
import { ConversationControls } from './controls/conversation-controls.tsx';
import { HeldLine } from './controls/held-line.tsx';
import { useInterrupt } from './controls/use-interrupt.ts';
import { ConversationList } from './conversation-list.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';
import { InspectionSwitch } from './inspector/inspection-switch.tsx';
import { ThreadRequestInspection } from './inspector/thread-request-inspection.tsx';
import { isWorking } from './is-working.ts';
import { pickWaitIdentity } from './pick-wait-identity.ts';
import { StartFreshControl } from './start-fresh-control.tsx';
import { ThreadTopBar } from './thread-top-bar.tsx';
import { ParticipantInterrupt } from './threads/participant-interrupt.tsx';
import { pickParticipantActivity } from './threads/pick-participant-activity.ts';
import type { Participant } from './threads/types.ts';
import type { InboxPreview } from './threads/use-thread-previews.ts';
import { toMessageAnchor } from './to-message-anchor.ts';
import { toTimelineMessage } from './to-timeline-message.ts';
import { TurnTroubleNotice } from './turn-trouble-notice.tsx';
import { placeInboxTurns } from './turns/place-inbox-turns.ts';
import { placeSentFiles } from './turns/place-sent-files.ts';
import { placeTurns } from './turns/place-turns.ts';
import { TranscriptSwitch } from './turns/transcript-switch.tsx';
import type { TurnEntry } from './turns/types.ts';
import { useTranscriptSwitch } from './turns/use-transcript-switch.ts';
import { useTurnWindows } from './turns/use-turn-windows.ts';
import { useTurns } from './turns/use-turns.ts';
import type { Message, ReplyPreview, RetryWait, ThreadID, TurnPreview } from './types.ts';
import type { Outbox } from './use-outbox.ts';
import { usePendingMessages } from './use-pending-messages.ts';
import { useTurnRecords } from './use-turn-records.ts';

const layout = css({
  display: 'flex',
  flexDirection: 'column',
  inset: '0',
  position: 'absolute',
});

const participants = css({ paddingInline: '4' });

const composerBar = css({
  maxWidth: '720px',
  marginInline: 'auto',
  width: 'full',
  paddingBlock: { base: '3', md: '5' },
  '& > form': { marginInline: 'auto', maxWidth: '696px', paddingInline: '4', width: 'full' },
});

const notice = css({
  color: 'textMuted',
  fontSize: 'sm',
  marginInline: 'auto',
  maxWidth: '696px',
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

interface ConversationView {
  readonly status: 'pending' | 'failed' | 'ready';
  readonly messages: readonly Message[];
  readonly replies: readonly ReplyPreview[];
  readonly turn: TurnPreview | null;
  readonly endedTurnIDs: readonly string[];
  readonly isLiveUnavailable: boolean;
  readonly hasEarlier: boolean;

  // when the first message of each page read so far was sent, oldest first
  readonly pageStarts: readonly number[];
  readonly isEarlierLoading: boolean;
  readonly isEarlierFailed: boolean;
  readonly onEarlierRetry: () => void;
  readonly onReloadRetry: () => void;

  // reads the messages again, and settles once the read ends
  readonly onReadOn: () => Promise<void>;

  // drops the words of a message the API confirmed forgotten, whether or not the stream says so
  readonly onForgotten: (messageID: string) => void;
}

export interface ThreadConversationProps {
  readonly linkedMessageID?: string | undefined;
  readonly threadID: ThreadID;

  readonly inboxID: InboxID | null;
  readonly agentLabel?: string | undefined;
  readonly isSendDisabled?: boolean | undefined;
  readonly header?: ReactNode;

  // who takes part, with the controls that change it
  readonly participants?: ReactNode;

  // what you set on the thread, in its options
  readonly settings?: ReactNode;

  // what other modules show of the thread, in its top bar
  readonly panels?: ReactNode;
  readonly conversation: ConversationView;
  readonly outbox: Outbox;

  // the words and the files in the composer that you have not sent yet
  readonly draft: Draft;
  readonly onDraftChange: (change: (draft: Draft) => Draft) => void;
  readonly onEarlierWanted: (wanted: boolean) => void;
  readonly shownWait: RetryWait | null;
  readonly members?: readonly Participant[] | undefined;
  readonly departedMembers?: readonly Participant[] | undefined;

  // the agents that no module can work with, once the list of agents tells
  readonly inactiveAgentIDs: ReadonlySet<string>;
  readonly names?: ReadonlyMap<string, string>;
  readonly previews?: ReadonlyMap<InboxID, InboxPreview>;
  readonly erasedMessageIDs?: readonly string[];
}

export function ThreadConversation(props: ThreadConversationProps): ReactNode {
  const queryClient = useQueryClient();
  const linkedMessageID = props.linkedMessageID;
  const conversation = props.conversation;
  const outbox = props.outbox;
  const inboxID = props.inboxID;
  const threadID = props.threadID;
  const members = props.members;
  const departedMembers = props.departedMembers;
  const isGroup = (members?.length ?? 0) > 1;

  const inboxIDs = useMemo(
    () => members?.map((member) => member.inboxID) ?? (inboxID === null ? [] : [inboxID]),
    [members, inboxID],
  );

  // The agents that take part come first, so the newest trouble shown is one of theirs.
  const historicalInboxes = useMemo(
    () => [...inboxIDs, ...(departedMembers ?? []).map((member) => member.inboxID)],
    [departedMembers, inboxIDs],
  );

  const labels = new Map(
    [...(members ?? []), ...(departedMembers ?? [])].map((member) => [
      member.inboxID,
      props.names?.get(member.agentID) ?? 'Agent',
    ]),
  );

  const transcript = useTranscriptSwitch();
  const records = useTurnRecords(transcript.isOn, conversation.pageStarts, historicalInboxes);
  const actors = useActors();
  const line = useWorkingLine(inboxID);

  const turns = useTurns(
    useTurnWindows(conversation.pageStarts, conversation.hasEarlier),
    conversation.status === 'ready',
    threadID,
    historicalInboxes,
  );

  const placed = placeSentFiles({
    messages: conversation.messages,

    // With several agents, one that left included, a file can come from one while another's turn runs.
    turns: labels.size > 1 ? [] : turns.turns,
  });

  const notes = useThreadNotes(
    { inboxIDs: historicalInboxes },
    placed.messages.map((message) => toTimelineMessage(message, actors.youID)),
  );

  const [sends, setSends] = useState(0);
  const [inspectionRevision, setInspectionRevision] = useState(0);
  const sharedInboxID = threadID === CONVERSATION_THREAD_ID ? CONVERSATION_THREAD_ID : null;
  const shownInboxID = props.isSendDisabled === true ? null : inboxID;

  useShownThread(shownInboxID);
  usePopupThread(sharedInboxID);

  // Without live updates, only the transcript tells that the turn on the page ended.
  const turnID = conversation.turn?.turnID;

  const hasTurnEnded =
    turnID !== undefined &&
    (records.endedTurnIDs.includes(turnID) ||
      turns.turns.some((stored) => stored.turnID === turnID && stored.endedAtMs !== null));

  const running = turns.turns.findLast(
    (stored) =>
      turns.inboxes.get(stored.turnID) === inboxID &&
      stored.endedAtMs === null &&
      !records.endedTurnIDs.includes(stored.turnID) &&
      !conversation.endedTurnIDs.includes(stored.turnID),
  );

  const storedTurn = running === undefined ? null : { turnID: running.turnID, text: '' };
  const turn = hasTurnEnded ? storedTurn : (conversation.turn ?? storedTurn);
  const retryWait = hasTurnEnded ? null : props.shownWait;
  const hasTurn = turn !== null || retryWait !== null;
  const interrupt = useInterrupt(turn?.turnID ?? pickWaitIdentity(retryWait), inboxID);
  const inboxPreviews = props.previews ?? new Map<InboxID, InboxPreview>();
  const pending = usePendingMessages(conversation.messages, props.erasedMessageIDs, outbox);

  const cutReplies = [...inboxPreviews.values()]
    .flatMap((preview) => preview.live.cutReplies)
    .filter((reply) => !pending.savedIDs.has(reply.messageID));

  const turnPlacement = {
    messages: placed.messages,
    turns: turns.turns,
    actions: turns.actions,
    stops: turns.stops,
    records: records.records,
    showsRecords: transcript.isOn,
    cutTexts: new Map(cutReplies.map((reply) => [reply.turnID, reply.text])),
  };

  const lines =
    labels.size > 1
      ? placeInboxTurns(turnPlacement, labels, turns.inboxes, records.inboxes)
      : placeTurns(turnPlacement);

  const participantActivity = isGroup
    ? pickParticipantActivity({
        members: members ?? [],
        labels,
        previews: inboxPreviews,
        turns,
        records,
      })
    : [];

  // In a group, the controls of the thread wait for the turn of any agent.
  const hasThreadTurn = hasTurn || participantActivity.some((activity) => activity.shown !== null);

  const replies = [
    ...conversation.replies,
    ...cutReplies.filter((reply) => reply.turnID === turn?.turnID),
  ];

  const shownPreviews = isGroup
    ? participantActivity.flatMap((activity) =>
        [...activity.replies, ...collectTurnReply(activity.turn)]
          .filter((draft) => draft.text.trim() !== '' && !pending.savedIDs.has(draft.messageID))
          .map((draft) => ({
            text: draft.text,
            messageID: draft.messageID,
            agentLabel: activity.label,
            key: `${activity.member.inboxID}/${draft.messageID}`,
          })),
      )
    : [...replies, ...collectTurnReply(conversation.turn)].filter(
        (draft) => !pending.savedIDs.has(draft.messageID),
      );

  const isLinkMissing =
    linkedMessageID !== undefined &&
    conversation.status === 'ready' &&
    !conversation.hasEarlier &&
    !conversation.messages.some((message) => message.messageID === linkedMessageID);

  const working = isWorking({
    messages: conversation.messages,
    turn,
    hasPendingSend: outbox.entries.some((entry) => entry.state === 'sending'),
    sentMessageID: pending.sentMessageID,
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
      {inboxIDs
        .filter((id) => id !== CONVERSATION_THREAD_ID)
        .map((id) => (
          <InboxApprovals key={id} inboxID={id} />
        ))}
      <ThreadTopBar header={props.header} panels={props.panels}>
        {props.participants === undefined ? null : (
          <div className={participants}>{props.participants}</div>
        )}
        {props.settings === undefined ? null : <div className={participants}>{props.settings}</div>}
        <StartFreshControl
          hasTurn={hasThreadTurn}
          isShown={members !== undefined}
          messages={conversation.messages}
          onStarted={readFreshStart}
          threadID={threadID}
        >
          {switches}
        </StartFreshControl>
        {members === undefined ? null : (
          <ConversationControls
            hasTurn={hasThreadTurn}
            inboxIDs={historicalInboxes}
            threadID={threadID}
          />
        )}
      </ThreadTopBar>
      {members === undefined ? null : <HeldLine hasTurn={hasThreadTurn} threadID={threadID} />}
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
        arrivals={
          conversation.messages.length +
          pending.pendingEntries.length +
          shownPreviews.reduce((total, draft) => total + draft.text.length, 0)
        }
        onEarlierWanted={props.onEarlierWanted}
        sends={sends}
        startKey={conversation.messages[0]?.messageID}
      >
        <ConversationList
          hasCompleteHistory={conversation.status === 'ready' && !conversation.hasEarlier}
          linkedMessageID={linkedMessageID}
          showsRecords={transcript.isOn}
          agentLabel={props.agentLabel}
          actors={actors}
          entries={pending.pendingEntries}
          filesAfter={placed.filesAfter}
          isWorking={
            isGroup
              ? working && !participantActivity.some((activity) => activity.shown !== null)
              : working
          }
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
          threadID={inboxID ?? undefined}
          previews={shownPreviews}
          participantActivity={
            isGroup ? (
              <div className={notice}>
                {participantActivity.map((activity) =>
                  activity.shown === null ? null : (
                    <div key={activity.member.membershipID}>
                      <p role="status">
                        {activity.label} is working. {activity.line}
                      </p>
                      <ParticipantInterrupt
                        inboxID={activity.member.inboxID}
                        name={activity.label}
                        turnID={activity.shown}
                      />
                    </div>
                  ),
                )}
              </div>
            ) : null
          }
        />
      </ConversationScroller>
      {isGroup ? (
        participantActivity.map((activity) => {
          const trouble = records.troubleByInbox.get(activity.member.inboxID);

          return trouble === undefined ? null : (
            <TurnTroubleNotice
              key={activity.member.membershipID}
              agentID={activity.member.agentID}
              agentLabel={activity.label}
              isAgentInactive={props.inactiveAgentIDs.has(activity.member.agentID)}
              retryWait={activity.wait}
              threadID={threadID}
              trouble={trouble}
            />
          );
        })
      ) : (
        <TurnTroubleNotice
          isAgentInactive={members?.some((member) => props.inactiveAgentIDs.has(member.agentID))}
          retryWait={retryWait}
          threadID={threadID}
          trouble={records.trouble}
        />
      )}
      <HeldCallsNotice />
      <PressWait press={interrupt.press} />
      {interrupt.error === null ? null : (
        <p className={notice} role="alert">
          {describePressError('The interrupt did not finish.', interrupt.error)}
        </p>
      )}
      <div className={composerBar}>
        <Composer
          draft={props.draft}
          isSendDisabled={props.isSendDisabled}
          onDraftChange={props.onDraftChange}
          onSend={(message) => {
            setSends(sends + 1);

            outbox.add(message);
          }}
          onInterrupt={hasTurn && !isGroup ? interrupt.interrupt : undefined}
        />
        <div className={css({ marginTop: '-1px' })}>
          <Ground />
        </div>
      </div>
    </main>
  );

  return (
    <ThreadRequestInspection
      agentLabel={props.agentLabel}
      actions={turns.actions}
      showsRecords={transcript.isOn}
      inboxes={turns.inboxes}
      labels={labels}
      messages={conversation.messages}
      revision={inspectionRevision}
      threadID={threadID}
      turns={turns.turns}
    >
      {content}
    </ThreadRequestInspection>
  );
}

interface InboxApprovalsProps {
  readonly inboxID: InboxID;
}

function InboxApprovals(props: InboxApprovalsProps): null {
  usePopupThread(props.inboxID);

  return null;
}

// What came before the first message shown stands among the earlier ones, once they load.
function dropEarliest(
  lines: ReadonlyMap<string | null, readonly TurnEntry[]>,
): ReadonlyMap<string | null, readonly TurnEntry[]> {
  return new Map([...lines].filter(([messageID]) => messageID !== null));
}
