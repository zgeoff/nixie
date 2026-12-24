import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { use, useState } from 'react';
import invariant from 'tiny-invariant';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { readAgain } from '../act/read-again.ts';
import { YouContext } from '../actors/you-context.ts';
import { ForgetConfirmation } from '../forget/forget-confirmation.tsx';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { useWebModules } from '../modules/use-web-modules.ts';
import { PRIVATE_WORDS_KEY } from '../private-words/constants.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { pickLeftBehindText } from './pick-left-behind-text.ts';
import { pickProgramModule } from './pick-program-module.ts';
import type { ActionRecord } from './types.ts';

export interface ActionForgetControlProps {
  readonly record: ActionRecord;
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
      record={props.record}
    />
  );
}

interface ActionForgetConfirmationProps extends ActionForgetControlProps {
  readonly onClosed: () => void;
}

const ACTION_SUBJECT_TYPE = 'kernel.action';

function ActionForgetConfirmation(props: ActionForgetConfirmationProps): ReactNode {
  const you = use(YouContext);
  const modules = useWebModules();

  invariant(you, 'render inside the signed-in app, which knows who you are');

  return (
    <ForgetConfirmation
      label="Forget this action"
      onClosed={props.onClosed}
      onForgotten={props.onForgotten}
      question="Forget this action for good? nixie erases its record of what the action was given and what came back. An action that has not happened yet never will."
      ranBy={pickProgramModule(props.record.operation, modules)}
      shownBy="kernel.result"
      stays={pickLeftBehindText(props.record, you.id, modules)}
      subject={{ type: ACTION_SUBJECT_TYPE, id: props.record.id }}
    />
  );
}
