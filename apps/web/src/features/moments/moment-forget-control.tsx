import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { MOMENT_SUBJECT_TYPE } from './constants.ts';

export interface MomentForgetControlProps {
  readonly version: number;
  readonly momentID: string;
  readonly onForgotten: () => void;
}

export function MomentForgetControl(props: MomentForgetControlProps): ReactNode {
  const isCatchingUp = useCatchingUp('moments.read');
  const queryClient = useQueryClient();
  const [version, setVersion] = useState<number | null>(null);

  if (version === null) {
    return (
      <Pressable
        kind="plain"
        size="small"
        label="Forget this moment"

        disabled={isCatchingUp}
        onClick={() => {
          setVersion(props.version);
        }}
        type="button"
      />
    );
  }

  return (
    <ForgetConfirmation
      call={{ operation: 'moments.forget', input: { momentID: props.momentID, version } }}
      label="Forget this moment"
      onClosed={() => {
        setVersion(null);
      }}
      onForgotten={() => {
        props.onForgotten();
        void queryClient.invalidateQueries({ queryKey: buildOperationKey('moments.find') });
      }}
      question="Forget this moment for good? You cannot undo it."
      shownBy="moments.read"
      subject={{ type: MOMENT_SUBJECT_TYPE, id: props.momentID }}
    />
  );
}
