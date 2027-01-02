import { css } from '@heynixie/design-system/css';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../../system/act/build-operation-query.ts';
import { readAgain } from '../../../system/act/read-again.ts';
import { InspectionSwitch } from '../inspector/inspection-switch.tsx';
import { TranscriptSwitch } from '../turns/transcript-switch.tsx';
import type { TranscriptSwitchState } from '../turns/use-transcript-switch.ts';

interface InspectionOptionsProps {
  readonly onClose: () => void;
  readonly transcript: TranscriptSwitchState;
}

const switchRow = css({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  columnGap: '4',
  '& > label': {
    display: 'inline-flex',
    alignItems: 'center',
    textStyle: 'menuGroup',
    gap: '2',
    minHeight: '44px',
    cursor: 'pointer',
  },
});

export function InspectionOptions(props: InspectionOptionsProps): ReactNode {
  const queryClient = useQueryClient();

  return (
    <div className={switchRow}>
      <InspectionSwitch onClose={props.onClose} />
      <TranscriptSwitch
        isOn={props.transcript.isOn}
        onChange={(isOn) => {
          props.transcript.setOn(isOn);

          if (isOn) {
            void readAgain(queryClient, buildOperationKey('agent.transcript'));
          }
        }}
      />
    </div>
  );
}
