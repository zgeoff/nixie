import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { readAgain } from '../act/read-again.ts';
import { ActionMenu } from '../design/action-menu/action-menu.tsx';
import { ForgetConfirmation } from '../forget/forget-confirmation.tsx';
import { useCatchingUp } from '../live/use-catching-up.ts';
import { dropActionWords } from './drop-action-words.ts';
import { dropActivitySummary } from './drop-activity-summary.ts';

export interface ActionForgetControlProps {
  readonly actionID: string;
  readonly onForgotten: () => void;
}

export function ActionForgetControl(props: ActionForgetControlProps): ReactNode {
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('kernel.result');
  const [isOpen, setOpen] = useState(false);

  return (
    <>
      <ActionMenu
        label="Tool actions"
        items={[
          {
            label: 'Forget',
            disabled: isCatchingUp,
            onSelect: () => {
              setOpen(true);
            },
          },
        ]}
      />
      {isOpen ? (
        <ForgetConfirmation
          subject={{ type: 'kernel.action', id: props.actionID }}
          label="Forget this action"
          question="Forget this action for good? nixie withdraws any pending questions and abandons pending sends for this action."
          shownBy="kernel.result"
          onClosed={() => {
            setOpen(false);
          }}
          onForgotten={() => {
            props.onForgotten();

            // The page drops the words itself, because the live updates may be away.
            void queryClient.resetQueries({
              queryKey: [...buildOperationKey('kernel.result'), { actionID: props.actionID }],
            });

            void dropActionWords(queryClient, props.actionID);
            dropActivitySummary(queryClient, props.actionID);
            void readAgain(queryClient, buildOperationKey('kernel.activity'));
          }}
        />
      ) : null}
    </>
  );
}
