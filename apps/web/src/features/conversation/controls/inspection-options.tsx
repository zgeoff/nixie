import { TickGroup, TickRow } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { InspectionSwitch } from '../inspector/inspection-switch.tsx';
import type { TranscriptSwitchState } from '../turns/use-transcript-switch.ts';

interface InspectionOptionsProps {
  readonly onClose: () => void;
  readonly transcript: TranscriptSwitchState;
}

export function InspectionOptions(props: InspectionOptionsProps): ReactNode {
  const queryClient = useQueryClient();

  return (
    <TickGroup legend="Show in this thread">
      <InspectionSwitch onClose={props.onClose} />
      <TickRow
        isTicked={props.transcript.isOn}
        label="Transcript records"
        onTick={(isOn) => {
          props.transcript.setOn(isOn);

          if (isOn) {
            void readAgain(queryClient, buildOperationKey('agent.transcript'));
          }
        }}
      />
    </TickGroup>
  );
}
