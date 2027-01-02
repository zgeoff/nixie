import { useId } from 'react';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Switch } from '../../system/design/switch/switch.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface DoNotDisturbSwitchProps {
  readonly settings: CallsRead['settings'];
}

// Keeps nixie from ringing you, on every device.
export function DoNotDisturbSwitch(props: DoNotDisturbSwitchProps): ReactNode {
  const save = useCallsChange('calls.change', props.settings);
  const change = save.change;
  const hint = useId();

  return (
    <div>
      <label
        className={css({
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '4',
          cursor: 'pointer',
        })}
      >
        <span className={css({ textStyle: 'menuPlace' })}>Do not disturb</span>
        <Switch
          label="Do not disturb"
          aria-describedby={hint}
          isOn={
            change.isPending ? change.variables.doNotDisturb === true : props.settings.doNotDisturb
          }
          disabled={change.isPending}
          onChange={(doNotDisturb) => {
            change.mutate({ doNotDisturb });
          }}
        />
      </label>
      <p id={hint} className={pageStyles.muted}>
        Silence incoming calls on all devices.
      </p>
      <PressWait press={save.press} />
      {change.isError ? (
        <p role="alert">{describePressError('The setting did not change.', change.error)}</p>
      ) : null}
    </div>
  );
}
