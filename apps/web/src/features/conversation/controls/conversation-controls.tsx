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
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { InboxID } from '../../../system/types.ts';
import { useNixieClient } from '../../../system/utils/use-nixie-client.ts';
import { useConversationCatchingUp } from '../use-conversation-catching-up.ts';
import { collectHoldSubjects } from './collect-hold-subjects.ts';
import { collectOfferedControls } from './collect-offered-controls.ts';
import { PendingConversationWork } from './pending-conversation-work.tsx';
import type { ConversationControl, HoldState } from './types.ts';
import { useHoldState } from './use-hold-state.ts';

export interface ConversationControlsProps {
  readonly threadID: string;

  // a turn is open, which a pause waits for
  readonly hasTurn: boolean;

  // the inbox of each agent in the thread now, which a pause holds
  readonly memberInboxIDs: readonly InboxID[];

  // the inbox of each agent of the thread, those that left included
  readonly inboxIDs: readonly InboxID[];
}

const row = css({
  alignItems: 'center',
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
};

// Pauses, resumes and stops the thread.
export function ConversationControls(props: ConversationControlsProps): ReactNode {
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const holds = useQuery(buildOperationQuery(nixie, 'kernel.status', {})).data?.holds;
  const state = useHoldState(props.threadID, props.inboxIDs);
  const pausedSubjects = collectHoldSubjects(props.threadID, props.memberInboxIDs);
  const resumedSubjects = collectHoldSubjects(props.threadID, props.inboxIDs);
  const isCatchingUp = useConversationCatchingUp();
  const [isConfirming, setConfirming] = useState(false);
  const pause = usePress('kernel.pause', holds);
  const resume = usePress('kernel.resume', holds);
  const stop = usePress('conversation.stop', holds);

  const runPause = async (): Promise<void> => {
    for (const subject of pausedSubjects) {
      await runOperation(pause, { only: subject });
    }
  };

  const runResume = async (): Promise<void> => {
    for (const subject of resumedSubjects) {
      await runOperation(resume, { only: subject });
    }
  };

  const sent = useMutation({
    mutationFn: async (control: ConversationControl): Promise<void> => {
      await match(control)
        .with('pause', runPause)
        .with('resume', runResume)
        .with('stop', async () => {
          await runPause();
          await runOperation(stop, { threadID: props.threadID, sendIDs: [] });
        })
        .exhaustive();
    },
    onSuccess: () => {
      setConfirming(false);
    },

    // Also after a failure, because a stop that fails partway has held the thread.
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
        <Pressable
          kind="plain"
          size="small"
          label={controlLabels[control]}
          disabled={isCatchingUp || sent.isPending}
          key={control}
          onClick={() => {
            if (control === 'stop') {
              setConfirming(true);
            } else {
              sent.mutate(control);
            }
          }}
        />
      ))}
      {isConfirming ? (
        <div aria-label="Stop the conversation" className={pageStyles.actions} role="group">
          <p>Stop interrupts any running turn and pauses the conversation.</p>
          <Pressable
            kind="pink"
            size="small"
            label="Stop the conversation"
            disabled={isCatchingUp || sent.isPending}
            onClick={() => {
              sent.mutate('stop');
            }}
          />
          <Pressable
            kind="plain"
            size="small"
            label="Keep it running"
            disabled={sent.isPending}
            onClick={() => {
              setConfirming(false);
            }}
          />
        </div>
      ) : null}
      <PendingConversationWork
        disabled={isCatchingUp}
        inboxIDs={props.inboxIDs}
        threadID={props.threadID}
      />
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
    .exhaustive();
}
