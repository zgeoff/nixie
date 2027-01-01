import type { ReactNode } from 'react';
import { TickBox } from '../../system/design/tick-box/tick-box.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface DoNotDisturbSwitchProps {
  readonly settings: CallsRead['settings'];
}

// Keeps nixie from ringing you, on every device.
export function DoNotDisturbSwitch(props: DoNotDisturbSwitchProps): ReactNode {
  const change = useCallsChange('calls.change', props.settings).change;

  return (
    <div>
      <label className={pageStyles.check}>
        <TickBox
          label="Do not disturb"
          isTicked={
            change.isPending ? change.variables.doNotDisturb === true : props.settings.doNotDisturb
          }
          disabled={change.isPending}
          onTick={(checked) => {
            change.mutate({ doNotDisturb: checked });
          }}
        />
        Do not disturb
      </label>
      <p className={pageStyles.muted}>While this is on, nixie does not call you.</p>
      {change.isError ? (
        <p role="alert">{describePressError('The setting did not change.', change.error)}</p>
      ) : null}
    </div>
  );
}
