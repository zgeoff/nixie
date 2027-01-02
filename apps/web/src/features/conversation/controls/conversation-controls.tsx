import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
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
import { ConfirmationDialog } from '../../../system/design/confirmation-dialog/confirmation-dialog.tsx';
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
  readonly isOpen: boolean;

  // a turn is open, which a pause waits for
  readonly hasTurn: boolean;

  // the inbox of each agent of the thread, those that left included
  readonly inboxIDs: readonly InboxID[];
}

const row = css({
  alignItems: 'center',
  display: 'grid',
  gap: '3',
  gridTemplateColumns: 'minmax(0, 1fr) auto',
});

const muted = css({ color: 'text.muted', textStyle: 'note' });

const controls = {
  pause: { label: 'Pause thread', hint: 'Let agents finish their current turn.' },
  resume: { label: 'Resume thread', hint: 'Let agents continue in this thread.' },
  stop: { label: 'Stop now', hint: 'Interrupt agents and pause this thread.' },
};

// Pauses, resumes and stops the thread.
export function ConversationControls(props: ConversationControlsProps): ReactNode {
  const hintID = useId();
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const holds = useQuery(buildOperationQuery(nixie, 'kernel.status', {})).data?.holds;
  const state = useHoldState(props.threadID);
  const holdSubjects = collectHoldSubjects(props.threadID);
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

  const status = state === null ? null : pickStatusText(state, props.hasTurn);
  const offered = state === null ? [] : collectOfferedControls(state);

  const feedback = (
    <>
      <PressWait press={pause} />
      <PressWait press={resume} />
      <PressWait press={stop} />
      {sent.isError ? (
        <p role="alert">
          {describePressError(`The ${sent.variables} did not finish.`, sent.error)}
        </p>
      ) : null}
    </>
  );

  return (
    <>
      <div
        aria-label="Controls for the conversation"
        className={css({ display: 'grid', gap: '2', textStyle: 'note' })}
        role="group"
      >
        {status === null ? null : <p role="status">{status}</p>}
        {offered.map((control) => (
          <div key={control} className={row}>
            <p id={hintID + control} className={muted}>
              {state === 'paused-by-nixie' && control === 'pause'
                ? 'Stay paused when the rest of nixie resumes.'
                : controls[control].hint}
            </p>
            <Pressable
              kind="plain"
              size="small"
              label={controls[control].label}
              aria-describedby={hintID + control}
              disabled={isCatchingUp || sent.isPending}
              onClick={() => {
                if (control === 'stop') {
                  sent.reset();

                  setConfirming(true);
                } else {
                  sent.mutate(control);
                }
              }}
            />
          </div>
        ))}
        {isConfirming ? (
          <ConfirmationDialog
            heading="Stop this thread?"
            onDismiss={
              sent.isPending
                ? null
                : () => {
                    setConfirming(false);
                  }
            }
          >
            <p>
              Agents stop their current turns now and wait until you resume this thread. You can
              cancel outgoing sends and timers separately.
            </p>
            {feedback}
            <div className={pageStyles.actions}>
              <Pressable
                kind="plain"
                size="medium"
                label="Cancel"
                data-dialog-focus=""
                disabled={sent.isPending}
                onClick={() => {
                  setConfirming(false);
                }}
              />
              <Pressable
                kind="pink"
                size="medium"
                label="Stop thread"
                disabled={isCatchingUp || sent.isPending || !offered.includes('stop')}
                onClick={() => {
                  sent.mutate('stop');
                }}
              />
            </div>
          </ConfirmationDialog>
        ) : (
          feedback
        )}
      </div>
      <PendingConversationWork
        threadID={props.threadID}
        isOpen={props.isOpen}
        disabled={isCatchingUp}
        inboxIDs={props.inboxIDs}
      />
    </>
  );
}

function pickStatusText(state: HoldState, hasTurn: boolean): string | null {
  return match(state)
    .with('none', () => null)
    .with('paused-by-nixie', () => 'All of nixie is paused.')
    .with('paused', () => (hasTurn ? 'Pause requested' : 'Paused'))
    .exhaustive();
}
