import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { CallTime } from './call-time.tsx';
import type { RunningCall } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface OtherCallProps {
  readonly agentName: string | undefined;
  readonly call: RunningCall;
}

// A call that another tab or another device carries, which you can still end from here.
export function OtherCall(props: OtherCallProps): ReactNode {
  const call = props.call;
  const hangUp = useCallsChange('calls.hang-up', call);
  const change = hangUp.change;

  return (
    <section aria-label="Call elsewhere" className={pageStyles.rowHeader}>
      <div>
        <div className={pageStyles.actions}>
          <p className={pageStyles.subheading}>Call with {props.agentName ?? 'nixie'}</p>
          {call.startedAtMs === null ? null : <CallTime startedAtMs={call.startedAtMs} />}
        </div>
        <p>
          {call.isHere
            ? 'The call is in another tab of this browser.'
            : 'A call is running on another device.'}
        </p>
      </div>
      <Pressable
        kind="pink"
        size="medium"
        label="Hang up"
        disabled={change.isPending}
        onClick={() => {
          change.mutate({ callID: call.callID });
        }}
      />
      <PressWait press={hangUp.press} />
      {change.isError ? (
        <p role="alert">{describePressError('The call did not end.', change.error)}</p>
      ) : null}
    </section>
  );
}
