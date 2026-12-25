import type { OutputOf } from '@heynixie/contract';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { readAgain } from '../act/read-again.ts';
import { ForgetConfirmation } from '../forget/forget-confirmation.tsx';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { PRIVATE_WORDS_KEY } from '../private-words/constants.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { dropActionWords } from './drop-action-words.ts';
import { useLeftBehind } from './use-left-behind.ts';

export interface ActionForgetControlProps {
  readonly actionID: string;

  // null unless you opened the action's private words
  readonly opened: OutputOf<'kernel.result'> | null;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

export function ActionForgetControl(props: ActionForgetControlProps): ReactNode {
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('kernel.result');
  const [isOpen, setOpen] = useState(false);

  if (!isOpen) {
    return (
      <button
        className={pageStyles.button}
        disabled={isCatchingUp}
        onClick={() => {
          setOpen(true);
        }}
        type="button"
      >
        Forget
      </button>
    );
  }

  return (
    <ActionForgetConfirmation
      actionID={props.actionID}
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={(mayLeaveQuotes) => {
        props.onForgotten(mayLeaveQuotes);

        // The page drops the words itself, because the live updates may be away.
        void queryClient.resetQueries({ queryKey: buildOperationKey('kernel.result') });
        void queryClient.resetQueries({ queryKey: PRIVATE_WORDS_KEY });
        void dropActionWords(queryClient);
        void readAgain(queryClient, buildOperationKey('kernel.activity'));
      }}
      opened={props.opened}
    />
  );
}

interface ActionForgetConfirmationProps extends ActionForgetControlProps {
  readonly onClosed: () => void;
}

const ACTION_SUBJECT_TYPE = 'kernel.action';

// Waits for what stays, so you read it before you can forget.
function ActionForgetConfirmation(props: ActionForgetConfirmationProps): ReactNode {
  const left = useLeftBehind(props.actionID).data;

  if (left === undefined) {
    return <p className={pageStyles.muted}>Loading…</p>;
  }

  return (
    <ForgetConfirmation
      label="Forget this action"
      needsEveryAnswer
      onClosed={props.onClosed}
      onForgotten={props.onForgotten}
      opened={props.opened}
      question="Forget this action for good? nixie erases its record of what the action was given and what came back. An action that has not happened yet never will."
      ranBy={left.ranBy}
      shownBy="kernel.result"
      stays={left.stays}
      subject={{ type: ACTION_SUBJECT_TYPE, id: props.actionID }}
    />
  );
}
