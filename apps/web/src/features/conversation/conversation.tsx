import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readAgain } from '../../system/act/read-again.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWorkingLine } from '../../system/live/use-working-line.ts';
import { useWebModules } from '../../system/modules/use-web-modules.ts';
import { HeldCallsNotice } from '../../system/shell/held-calls-notice.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import { Composer } from './composer/composer.tsx';
import { ConversationList } from './conversation-list.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';
import { isWorking } from './is-working.ts';
import { NoRoomNotice } from './no-room-notice.tsx';
import { pickWaitIdentity } from './pick-wait-identity.ts';
import { RetryWaitContext } from './retry-wait-context.ts';
import { StartFreshControl } from './start-fresh-control.tsx';
import { useStop } from './stop/use-stop.ts';
import { toMessageAnchor } from './to-message-anchor.ts';
import { toTimelineMessage } from './to-timeline-message.ts';
import { TurnTroubleNotice } from './turn-trouble-notice.tsx';
import { collectTurnWindows } from './turns/collect-turn-windows.ts';
import { placeTurns } from './turns/place-turns.ts';
import { TranscriptSwitch } from './turns/transcript-switch.tsx';
import type { TurnEntry } from './turns/types.ts';
import { useTranscriptSwitch } from './turns/use-transcript-switch.ts';
import { useTurns } from './turns/use-turns.ts';
import { useConversation } from './use-conversation.ts';
import { useSharedOutbox } from './use-shared-outbox.ts';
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

export interface ConversationProps {
  // the message that a link opens the page at
  readonly linkedMessageID?: string | undefined;
}

export function Conversation(props: ConversationProps): ReactNode {
  const queryClient = useQueryClient();
  const [isEarlierWanted, setEarlierWanted] = useState(false);
  const linkedMessageID = props.linkedMessageID;
  const conversation = useConversation(isEarlierWanted, linkedMessageID);
  const shownWait = use(RetryWaitContext);
  const transcript = useTranscriptSwitch();
  const records = useTurnRecords(transcript.isOn, conversation.pageStarts.length);
  const outbox = useSharedOutbox();
  const actors = useActors();

  const notes = useThreadNotes(
    CONVERSATION_THREAD_ID,
    conversation.messages.map((message) => toTimelineMessage(message, actors.youID)),
  );

  const line = useWorkingLine(CONVERSATION_THREAD_ID);
  const modules = useWebModules();
  const [sends, setSends] = useState(0);

  useShownThread(CONVERSATION_THREAD_ID);

  // Without live updates, only the transcript tells that the turn on the page ended.
  const hasTurnEnded =
    conversation.turn !== null && records.endedTurnIDs.includes(conversation.turn.turnID);

  const turn = hasTurnEnded ? null : conversation.turn;
  const retryWait = hasTurnEnded ? null : shownWait;
  const canStop = turn !== null || retryWait !== null;

  const stop = useStop({
    identity: turn?.turnID ?? pickWaitIdentity(retryWait),
    turnID: turn?.turnID ?? null,
  });

  const turns = useTurns(
    collectTurnWindows(conversation.pageStarts, conversation.hasEarlier),
    conversation.status === 'ready',
  );

  const lines = placeTurns({
    messages: conversation.messages,
    turns: turns.turns,
    actions: turns.actions,
    records: records.records,
    showsRecords: transcript.isOn,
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
  return (
    <main className={layout}>
      <StartFreshControl
        canStop={canStop}
        messages={conversation.messages}
        onStarted={readFreshStart}
      >
        <TranscriptSwitch isOn={transcript.isOn} onChange={transcript.setOn} />
      </StartFreshControl>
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
        <p className={notice} role="status">
          Loading earlier messages…
        </p>
      ) : null}
      <ConversationScroller
        anchor={linkedMessageID === undefined ? undefined : toMessageAnchor(linkedMessageID)}
        arrivals={conversation.messages.length + outbox.entries.length + (turn?.text.length ?? 0)}
        onEarlierWanted={setEarlierWanted}
        sends={sends}
        startKey={conversation.messages[0]?.messageID}
      >
        {conversation.status === 'ready' &&
        conversation.messages.length === 0 &&
        outbox.entries.length === 0 ? (
          <p className={notice}>No messages yet. Write to nixie below.</p>
        ) : null}
        <ConversationList
          actors={actors}
          entries={outbox.entries}
          isWorking={working}
          line={retryWait === null ? line : null}
          lines={conversation.hasEarlier ? dropEarliest(lines) : lines}
          messages={conversation.messages}
          onDiscard={outbox.discard}
          onForgotten={conversation.onForgotten}
          onSend={outbox.send}
          renderNotesAfter={notes.renderAfter}
          stoppedActionIDs={stop.stoppedActionIDs}
          turn={turn}
        />
      </ConversationScroller>
      <TurnTroubleNotice retryWait={retryWait} trouble={records.trouble} />
      <NoRoomNotice refusedActionID={records.refusedActionID} />
      <HeldCallsNotice />
      <PressWait press={stop.press} />
      {stop.error === null ? null : (
        <p className={notice} role="alert">
          {describePressError('The stop did not go through.', stop.error)}
        </p>
      )}
      {stop.isQueueUnread ? (
        <p className={notice} role="alert">
          The turn stopped, but mail that it had queued may still go. See Activity.
        </p>
      ) : null}
      <div className={composerBar}>
        <Composer
          canListen={modules.some((module) => module.canListen === true)}
          draft={outbox.draft}
          onDraftChange={outbox.updateDraft}
          onSend={(message) => {
            setSends(sends + 1);

            outbox.add(message);
          }}
          onStop={canStop ? stop.stop : undefined}
        />
      </div>
    </main>
  );
}

// What came before the first message shown stands among the earlier ones, once they load.
function dropEarliest(
  lines: ReadonlyMap<string | null, readonly TurnEntry[]>,
): ReadonlyMap<string | null, readonly TurnEntry[]> {
  return new Map([...lines].filter(([messageID]) => messageID !== null));
}
