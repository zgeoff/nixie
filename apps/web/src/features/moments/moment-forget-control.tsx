import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { ActionMenu } from '../../system/design/action-menu/action-menu.tsx';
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

  return (
    <>
      <ActionMenu
        label="Moment actions"
        items={[
          {
            label: 'Forget this moment',
            disabled: isCatchingUp,
            onSelect: () => {
              setVersion(props.version);
            },
          },
        ]}
      />
      {version === null ? null : (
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
          question="This removes the saved moment, your note and its reflections."
          otherRecords="The original conversation stays intact."
          shownBy="moments.read"
          subject={{ type: MOMENT_SUBJECT_TYPE, id: props.momentID }}
        />
      )}
    </>
  );
}
