import { TickBox } from '@heynixie/design-system';
import type { ReactNode } from 'react';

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
