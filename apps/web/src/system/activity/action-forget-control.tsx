import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { readAgain } from '../act/read-again.ts';
import { ForgetConfirmation } from '../forget/forget-confirmation.tsx';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { PRIVATE_WORDS_KEY } from '../private-words/constants.ts';
import { pageStyles } from '../shell/page-styles.ts';

export interface ActionForgetControlProps {
  readonly actionID: string;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

const ACTION_SUBJECT_TYPE = 'kernel.action';

// Forgets what a tool call of the assistant was given and what came back.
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
    <ForgetConfirmation
      label="Forget this action"
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={(mayLeaveQuotes) => {
        props.onForgotten(mayLeaveQuotes);

        // The page drops the words itself, because the live updates may be away.
        void queryClient.resetQueries({ queryKey: buildOperationKey('kernel.result') });
        void queryClient.resetQueries({ queryKey: PRIVATE_WORDS_KEY });
        void readAgain(queryClient, buildOperationKey('kernel.activity'));
      }}
      question="Forget this action for good? nixie erases its record of what the action was given and what came back. An action that has not happened yet never will. What nixie wrote to make this call stays in its own record."
      shownBy="kernel.result"
      subject={{ type: ACTION_SUBJECT_TYPE, id: props.actionID }}
    />
  );
}
