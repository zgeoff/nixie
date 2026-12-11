import type { ReactNode } from 'react';
import { useIsHydrated } from '../conversation/use-is-hydrated';
import { css } from '../styled-system/css';

export interface TranscriptSwitchProps {
  readonly isOn: boolean;
  readonly onChange: (isOn: boolean) => void;
}

const label = css({ color: 'textMuted', display: 'block', fontSize: 'sm', textAlign: 'end' });

export function TranscriptSwitch(props: TranscriptSwitchProps): ReactNode {
  const isHydrated = useIsHydrated();

  return (
    <label className={label}>
      <input
        checked={props.isOn}
        disabled={!isHydrated}
        onChange={(event) => {
          props.onChange(event.target.checked);
        }}
        type="checkbox"
      />{' '}
      Show what the model was sent
    </label>
  );
}
