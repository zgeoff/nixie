import { ConfirmDialog, List, Note, Pressable, Row } from '@heynixie/design-system';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { match } from 'ts-pattern';
import {
  buildOperationKey,
  buildOperationQuery,
} from '../../../system/act/build-operation-query.ts';
import { PressError } from '../../../system/act/press-error.tsx';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { readAgain } from '../../../system/act/read-again.ts';
import { runOperation } from '../../../system/act/run-operation.ts';
import { usePress } from '../../../system/act/use-press.ts';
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

const controls = {
  pause: { title: 'Pause', label: 'Pause thread', hint: 'Agents finish their current turn first.' },
  resume: { title: 'Resume', label: 'Resume thread', hint: 'Agents continue in this thread.' },
  stop: { title: 'Stop', label: 'Stop now', hint: 'Interrupts the agents and pauses the thread.' },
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
      <PressError
        error={sent.error}
      >{`The ${sent.variables ?? 'press'} did not finish.`}</PressError>
    </>
  );

  return (
    <>
      <div aria-label="Controls for the conversation" role="group">
        {status === null ? null : <Note role="status">{status}</Note>}
        <List density="compact">
          {offered.map((control) => (
            <Row
              end={
                <Pressable
                  aria-describedby={hintID + control}
                  disabled={isCatchingUp || sent.isPending}
                  kind="plain"
                  label={controls[control].label}
                  onClick={() => {
                    if (control === 'stop') {
                      sent.reset();

                      setConfirming(true);
                    } else {
                      sent.mutate(control);
                    }
                  }}
                  size="small"
                />
              }
              facts={
                <span id={hintID + control}>
                  {state === 'paused-by-nixie' && control === 'pause'
                    ? 'Stays paused when the rest of nixie resumes.'
                    : controls[control].hint}
                </span>
              }

              // Pause and Resume take turns in one row, so the button you pressed keeps the focus.
              key={control === 'stop' || state === 'paused-by-nixie' ? control : 'hold'}
              title={controls[control].title}
            />
          ))}
        </List>
        {isConfirming ? (
          <ConfirmDialog
            cancelLabel="Cancel"
            confirmLabel="Stop thread"
            heading="Stop this thread?"
            isDisabled={isCatchingUp || !offered.includes('stop')}
            isPending={sent.isPending}
            onCancel={() => {
              setConfirming(false);
            }}
            onConfirm={() => {
              sent.mutate('stop');
            }}
            status={feedback}
          >
            Agents stop their current turns and wait until you resume this thread. Outgoing sends
            and timers stay, and you can cancel each one.
          </ConfirmDialog>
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
