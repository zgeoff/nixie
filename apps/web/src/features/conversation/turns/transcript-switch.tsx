import type { ReactNode } from 'react';
import { TickBox } from '../../../system/design/tick-box/tick-box.tsx';

export interface TranscriptSwitchProps {
  readonly isOn: boolean;
  readonly onChange: (isOn: boolean) => void;
}

export function TranscriptSwitch(props: TranscriptSwitchProps): ReactNode {
  return (
    <label>
      <TickBox label="Transcript records" isTicked={props.isOn} onTick={props.onChange} />
      Transcript records
    </label>
  );
}
