import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use, useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { readAgain } from '../../system/act/read-again.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { useActors } from '../../system/actors/use-actors.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { useShownThread } from '../../system/live/use-shown-thread.ts';
import { useWorkingLine } from '../../system/live/use-working-line.ts';
import { ThreadQuestions } from '../../system/questions/thread-questions.tsx';
import { HeldCallsNotice } from '../../system/shell/held-calls-notice.tsx';
import { CONVERSATION_THREAD_ID } from '../../system/timeline/constants.ts';
import { useThreadNotes } from '../../system/timeline/use-thread-notes.tsx';
import { Composer } from './composer.tsx';
import { ConversationList } from './conversation-list.tsx';
import { ConversationScroller } from './conversation-scroller.tsx';
import { isWorking } from './is-working.ts';
import { NoRoomNotice } from './no-room-notice.tsx';
import { pickWaitIdentity } from './pick-wait-identity.ts';
import { RetryWaitContext } from './retry-wait-context.ts';
import { StartFreshControl } from './start-fresh-control.tsx';
import { toTimelineMessage } from './to-timeline-message.ts';
import { TurnTroubleNotice } from './turn-trouble-notice.tsx';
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

export function Conversation(): ReactNode {
  const queryClient = useQueryClient();
  const [isEarlierWanted, setEarlierWanted] = useState(false);
  const conversation = useConversation(isEarlierWanted);
  const shownWait = use(RetryWaitContext);
  const records = useTurnRecords();
  const outbox = useSharedOutbox();
  const actors = useActors();
  const line = useWorkingLine(CONVERSATION_THREAD_ID);

  const notes = useThreadNotes(
    CONVERSATION_THREAD_ID,
    conversation.messages.map((message) => toTimelineMessage(message, actors.youID)),
  );

  const [sends, setSends] = useState(0);

  useShownThread(CONVERSATION_THREAD_ID);

  // Without live updates, only the transcript tells that the turn on the page ended.
  const hasTurnEnded =
    conversation.turn !== null && records.endedTurnIDs.includes(conversation.turn.turnID);

  const turn = hasTurnEnded ? null : conversation.turn;
  const retryWait = hasTurnEnded ? null : shownWait;
  const stopPress = usePress('agent.interrupt', turn?.turnID ?? pickWaitIdentity(retryWait));

  const interrupt = useMutation({
    mutationFn: () => runOperation(stopPress, { threadID: CONVERSATION_THREAD_ID }),
  });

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

  const canStop = turn !== null || retryWait !== null;

  // The composer and the unsent messages stay while the conversation loads or fails to, so a
  // slow or lost connection never hides words the owner has not sent.
  return (
    <main className={layout}>
      <StartFreshControl
        canStop={canStop}
        messages={conversation.messages}
        onStarted={readFreshStart}
      />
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
          endedTurns={conversation.endedTurns}
          entries={outbox.entries}
          isWorking={working}
          line={retryWait === null ? line : null}
          messages={conversation.messages}
          onDiscard={outbox.discard}
          onForgotten={conversation.onForgotten}
          onSend={outbox.send}
          renderNotesAfter={notes.renderAfter}
          turn={turn}
        />
      </ConversationScroller>
      <TurnTroubleNotice retryWait={retryWait} trouble={records.trouble} />
      <NoRoomNotice refusedActionID={records.refusedActionID} />
      <HeldCallsNotice />
      <ThreadQuestions threadID={CONVERSATION_THREAD_ID} />
      <PressWait press={stopPress} />
      {interrupt.isError ? (
        <p className={notice} role="alert">
          {describePressError('The stop did not go through.', interrupt.error)}
        </p>
      ) : null}
      <div className={composerBar}>
        <Composer
          onTextChange={outbox.setDraft}
          onSend={(text) => {
            setSends(sends + 1);

            outbox.add(text);
          }}
          text={outbox.draft}
          onStop={
            canStop
              ? () => {
                  interrupt.mutate();
                }
              : undefined
          }
        />
      </div>
    </main>
  );
}
