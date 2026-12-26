import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { MOMENT_SUBJECT_TYPE } from './constants.ts';

export interface MomentForgetControlProps {
  readonly momentID: string;
  readonly onForgotten: (mayLeaveQuotes: boolean) => void;
}

export function MomentForgetControl(props: MomentForgetControlProps): ReactNode {
  const isCatchingUp = useCatchingUp('moments.read');
  const queryClient = useQueryClient();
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
        Forget this moment
      </button>
    );
  }

  return (
    <ForgetConfirmation
      label="Forget this moment"
      onClosed={() => {
        setOpen(false);
      }}
      onForgotten={(mayLeaveQuotes) => {
        props.onForgotten(mayLeaveQuotes);
        void queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.find') });
      }}
      question="Forget this moment for good? You cannot undo it."
      shownBy="moments.read"
      subject={{ type: MOMENT_SUBJECT_TYPE, id: props.momentID }}
    />
  );
}
