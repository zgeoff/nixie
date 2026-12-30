import type { ReactNode } from 'react';
import { css } from '../../../styled-system/css';

export interface TranscriptSwitchProps {
  readonly isOn: boolean;
  readonly onChange: (isOn: boolean) => void;
}

const label = css({
  alignItems: 'center',
  color: 'textMuted',
  cursor: 'pointer',
  display: 'inline-flex',
  gap: '2',
});

export function TranscriptSwitch(props: TranscriptSwitchProps): ReactNode {
  return (
    <label className={label}>
      <input
        checked={props.isOn}
        onChange={(event) => {
          props.onChange(event.target.checked);
        }}
        type="checkbox"
      />
      Show transcript records
    </label>
  );
}
