import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';
import { TickBox } from '../../../system/design/tick-box/tick-box.tsx';

export interface TranscriptSwitchProps {
  readonly isOn: boolean;
  readonly onChange: (isOn: boolean) => void;
}

const label = css({
  alignItems: 'center',
  color: 'text.muted',
  textStyle: 'note',
  minHeight: '44px',
  cursor: 'pointer',
  display: 'inline-flex',
  gap: '2',
});

export function TranscriptSwitch(props: TranscriptSwitchProps): ReactNode {
  return (
    <label className={label}>
      <TickBox label="Show transcript records" isTicked={props.isOn} onTick={props.onChange} />
      Show transcript records
    </label>
  );
}
