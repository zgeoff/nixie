import { SettingRow, Switch } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

interface DoNotDisturbSwitchProps {
  readonly settings: CallsRead['settings'];
}

// Keeps nixie from ringing you, on every device.
export function DoNotDisturbSwitch(props: DoNotDisturbSwitchProps): ReactNode {
  const save = useCallsChange('calls.change', props.settings);
  const change = save.change;

  return (
    <SettingRow
      control={(ids) => (
        <Switch
          aria-describedby={ids.describedBy}
          disabled={change.isPending}
          isOn={
            change.isPending ? change.variables.doNotDisturb === true : props.settings.doNotDisturb
          }
          label="Do not disturb"
          onChange={(doNotDisturb) => {
            change.mutate({ doNotDisturb });
          }}
        />
      )}
      hint="Silences calls on every device. The rest of nixie keeps running."
      label="Do not disturb"
    >
      {save.press.state === 'idle' && !change.isError ? null : (
        <>
          <PressWait press={save.press} />
          <PressError error={change.error}>The setting did not change.</PressError>
        </>
      )}
    </SettingRow>
  );
}
