import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { match } from 'ts-pattern';
import { css } from '../../../styled-system/css';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { CONVERSATION_THREAD_ID } from '../../../system/timeline/constants.ts';
import type { HoldState } from '../../../system/timeline/types.ts';
import { useHoldState } from '../../../system/timeline/use-hold-state.ts';
import type { InboxID } from '../../../system/types.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { useConversationCatchingUp } from '../use-conversation-catching-up.ts';
import { collectOfferedControls } from './collect-offered-controls.ts';
import { PendingConversationWork } from './pending-conversation-work.tsx';
import type { ConversationControl } from './types.ts';

export interface ConversationControlsProps {
  // a turn is open, which a pause waits for
  readonly hasTurn: boolean;

  // the inbox of each agent of the conversation, those that left included
  readonly inboxIDs: readonly InboxID[];
}

const row = css({
  alignItems: 'baseline',
  display: 'flex',
  flexWrap: 'wrap',
  fontSize: 'sm',
  gap: '2',
  marginInline: 'auto',
  maxWidth: '3xl',
  paddingBlock: '1',
  paddingInline: '4',
  width: 'full',
});

const muted = css({ color: 'textMuted' });

const controlLabels: Readonly<Record<ConversationControl, string>> = {
  pause: 'Pause',
  resume: 'Resume',
  stop: 'Stop',
  restart: 'Restart',
};

// Every agent of the conversation works for its thread, and the first agent's inbox may be older than
// that. The hold the page shows comes last, so a press that ends between the two can be made again.
const holdSubjects = [
  { type: 'conversation.thread', id: CONVERSATION_THREAD_ID },
  { type: 'threads.thread', id: CONVERSATION_THREAD_ID },
];

// Pauses, resumes, stops and restarts the conversation.
export function ConversationControls(props: ConversationControlsProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const holds = useQuery(buildOperationQuery(nixie, 'kernel.status', {})).data?.holds;
  const state = useHoldState();
  const isCatchingUp = useConversationCatchingUp();
  const [isConfirming, setConfirming] = useState(false);
  const pause = usePress('kernel.pause', holds);
  const resume = usePress('kernel.resume', holds);
  const stop = usePress('conversation.stop', holds);

  const runPause = async (): Promise<void> => {
    for (const subject of holdSubjects) {
      await runOperation(pause, { only: subject });
    }
  };

  const runResume = async (): Promise<void> => {
    for (const subject of holdSubjects) {
      await runOperation(resume, { only: subject });
    }
  };

  const sent = useMutation({
    mutationFn: async (control: ConversationControl): Promise<void> => {
      await match(control)
        .with('pause', runPause)
        .with('resume', 'restart', runResume)
        .with('stop', async () => {
          await runPause();
          await runOperation(stop, { sendIDs: [] });
        })
        .exhaustive();
    },
    onSuccess: () => {
      setConfirming(false);
    },

    // Also after a failure, because a stop that fails partway has held the conversation.
    onSettled: () =>
      Promise.all([
        readAgain(queryClient, buildOperationKey('kernel.status')),
        readAgain(queryClient, [...buildOperationKey('kernel.activity'), 'hold']),
        readAgain(queryClient, [...buildOperationKey('kernel.activity'), 'stops']),
      ]),
  });

  if (state === null) {
    return null;
  }

  const status = pickStatusText(state, props.hasTurn);

  return (
    <div aria-label="Controls for the conversation" className={row} role="group">
      {status === null ? null : (
        <span className={muted} role="status">
          {status}
        </span>
      )}
      {collectOfferedControls(state).map((control) => (
        <button
          className={pageStyles.button}
          disabled={isCatchingUp || sent.isPending}
          key={control}
          onClick={() => {
            if (control === 'stop') {
              setConfirming(true);
            } else {
              sent.mutate(control);
            }
          }}
          type="button"
        >
          {controlLabels[control]}
        </button>
      ))}
      {isConfirming ? (
        <div aria-label="Stop the conversation" className={pageStyles.actions} role="group">
          <p>Stop interrupts any running turn and pauses the conversation.</p>
          <button
            className={pageStyles.button}
            disabled={isCatchingUp || sent.isPending}
            onClick={() => {
              sent.mutate('stop');
            }}
            type="button"
          >
            Stop the conversation
          </button>
          <button
            className={pageStyles.button}
            disabled={sent.isPending}
            onClick={() => {
              setConfirming(false);
            }}
            type="button"
          >
            Keep it running
          </button>
        </div>
      ) : null}
      <PendingConversationWork disabled={isCatchingUp} inboxIDs={props.inboxIDs} />
      <PressWait press={pause} />
      <PressWait press={resume} />
      <PressWait press={stop} />
      {sent.isError ? (
        <p role="alert">
          {describePressError(
            `The ${controlLabels[sent.variables].toLowerCase()} did not finish.`,
            sent.error,
          )}
        </p>
      ) : null}
    </div>
  );
}

function pickStatusText(state: HoldState, hasTurn: boolean): string | null {
  return match(state)
    .with('none', 'paused-by-nixie', () => null)
    .with('paused', () => (hasTurn ? 'Pause requested' : 'Paused'))
    .with('stopped', () => 'Stopped')
    .exhaustive();
}
