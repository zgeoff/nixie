import { Empty, Ground, Loading, Note, ReadFailure } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useMemo, useRef, useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readAgain } from '../../system/act/read-again.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWorkingLine } from '../../system/live/use-working-line.ts';
import { usePopupThread } from '../../system/questions/use-popup-thread.ts';
import { HeldCallsNotice } from '../../system/shell/held-calls-notice.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import type { InboxID } from '../../system/types.ts';
import { useKeptFocus } from '../../system/utils/use-kept-focus.ts';
import { collectTurnReply } from './collect-turn-reply.ts';
import { Composer } from './composer/composer.tsx';
import type { Draft } from './composer/types.ts';
import { ConversationControls } from './controls/conversation-controls.tsx';
import { HeldLine } from './controls/held-line.tsx';
import { InspectionOptions } from './controls/inspection-options.tsx';
import { useHoldState } from './controls/use-hold-state.ts';
import { useInterrupt } from './controls/use-interrupt.ts';
import { ConversationList } from './conversation-list.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';
import { ThreadRequestInspection } from './inspector/thread-request-inspection.tsx';
import { isWorking } from './is-working.ts';
import { pickWaitIdentity } from './pick-wait-identity.ts';
import { StartFreshControl } from './start-fresh-control.tsx';
import { ThreadTopBar } from './thread-top-bar.tsx';
import { ParticipantInterrupt } from './threads/participant-interrupt.tsx';
import { pickParticipantActivity } from './threads/pick-participant-activity.ts';
import type { Participant, ThreadRead } from './threads/types.ts';
import type { InboxPreview } from './threads/use-thread-previews.ts';
import { toMessageAnchor } from './to-message-anchor.ts';
import { toTimelineMessage } from './to-timeline-message.ts';
import { TurnTroubleNotice } from './turn-trouble-notice.tsx';
import { placeInboxTurns } from './turns/place-inbox-turns.ts';
import { placeSentFiles } from './turns/place-sent-files.ts';
import { placeTurns } from './turns/place-turns.ts';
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

const composerBar = css({
  maxWidth: '720px',
  marginInline: 'auto',
  width: 'full',
  paddingBlock: { base: '3', md: '5' },
  '& > form': { marginInline: 'auto', maxWidth: '696px', paddingInline: '4', width: 'full' },
});

// Lines up what the thread says about itself with its messages.
const notice = css({
  marginInline: 'auto',
  maxWidth: '696px',
  paddingBlock: '2',
  paddingInline: '4',
  width: 'full',
  _empty: { display: 'none' },
});

// Lies over the top of the thread and takes no room, so the message you read stays put when it goes.
const overThread = css({
  height: '0',
  position: 'relative',
  zIndex: '1',
  '& > div': { backgroundColor: 'canvas' },
});

interface ConversationView {
  readonly status: 'pending' | 'failed' | 'missing' | 'ready';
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
  readonly thread: ThreadRead['thread'] | undefined;

  // who takes part, with the controls that change it
  readonly participants?: ((working: ReadonlySet<InboxID>) => ReactNode) | undefined;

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
  const hold = useHoldState(threadID);
  const page = useRef<HTMLElement>(null);

  useKeptFocus(page);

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
    {
      inboxIDs: historicalInboxes,
      sinceMs: placed.messages.reduce<number | null>(
        (earliest, message) =>
          earliest === null ? message.atMs : Math.min(earliest, message.atMs),
        null,
      ),
      actionIDs: new Set(
        turns.turns.flatMap((turn) =>
          turn.tools.flatMap((tool) => (tool.actionID === null ? [] : [tool.actionID])),
        ),
      ),
    },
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

  const hasParticipantTurn = participantActivity.some((activity) => activity.shown !== null);
  const hasTurn = turn !== null || retryWait !== null || hasParticipantTurn;

  const working = new Set<InboxID>(
    participantActivity.flatMap((activity) =>
      activity.shown === null ? [] : [activity.member.inboxID],
    ),
  );

  if (!isGroup && inboxID !== null && turn !== null) {
    working.add(inboxID);
  }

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

  const showsSpinner = isWorking({
    messages: conversation.messages,
    turn,
    hasPendingSend: outbox.entries.some((entry) => entry.state === 'sending'),
    sentMessageID: pending.sentMessageID,
    youID: actors.youID,
    isPaused: hold === 'paused' || hold === 'paused-by-nixie',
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
  const content = (
    <main className={layout} ref={page}>
      {inboxIDs
        .filter((id) => id !== CONVERSATION_THREAD_ID)
        .map((id) => (
          <InboxApprovals key={id} inboxID={id} />
        ))}
      <ThreadTopBar
        panels={props.panels}
        participants={props.participants?.(working)}
        thread={props.thread}
        people={(members ?? []).map((member) => ({
          name: props.names?.get(member.agentID) ?? 'Agent',
          isWorking: working.has(member.inboxID),
        }))}
      >
        {(isOpen, onClose) => (
          <>
            <InspectionOptions onClose={onClose} transcript={transcript} />
            {props.settings}
            {members === undefined ? null : (
              <ConversationControls
                threadID={threadID}
                isOpen={isOpen}
                hasTurn={hasTurn}
                inboxIDs={historicalInboxes}
              />
            )}
            <StartFreshControl
              threadID={threadID}
              isShown={members !== undefined}
              hasTurn={hasTurn}
              messages={conversation.messages}
              onStarted={readFreshStart}
            />
          </>
        )}
      </ThreadTopBar>
      {members === undefined ? null : <HeldLine hasTurn={hasTurn} threadID={threadID} />}
      <div className={notice}>
        {conversation.status === 'pending' ? <Loading>Loading the conversation…</Loading> : null}
        {conversation.status === 'failed' ? (
          <ReadFailure onRetry={conversation.onReloadRetry} size="inline">
            The conversation did not load.
          </ReadFailure>
        ) : null}
        {conversation.status === 'missing' ? (
          <div role="alert">
            <Empty>No thread has this ID.</Empty>
          </div>
        ) : null}
        {conversation.isLiveUnavailable ? (
          <Note role="status">
            Live updates unavailable. nixie reads the conversation again each minute.
          </Note>
        ) : null}
        {conversation.isEarlierFailed ? (
          <ReadFailure onRetry={conversation.onEarlierRetry} size="inline">
            The earlier messages did not load.
          </ReadFailure>
        ) : null}
        {isLinkMissing ? (
          <Note role="status">The message that this link names isn’t in the conversation.</Note>
        ) : null}
        {turns.isFailed ? (
          <ReadFailure onRetry={turns.retry} size="inline">
            What nixie did in some turns did not load.
          </ReadFailure>
        ) : null}
        {notes.isFailed ? (
          <ReadFailure onRetry={notes.retry} size="inline">
            Some changes nixie made did not load.
          </ReadFailure>
        ) : null}
      </div>
      {conversation.isEarlierLoading ? (
        <div className={overThread}>
          <div className={notice}>
            <Loading>Loading earlier messages…</Loading>
          </div>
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
          isWorking={isGroup ? showsSpinner && !hasParticipantTurn : showsSpinner}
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
                      <Note role="status">
                        {activity.label} is working. {activity.line}
                      </Note>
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
      <div className={notice}>
        <PressError error={interrupt.error}>The interrupt did not finish.</PressError>
      </div>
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
      changes={notes.actions}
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
