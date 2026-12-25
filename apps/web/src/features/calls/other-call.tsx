import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { RunningCall } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface OtherCallProps {
  readonly call: RunningCall;
}

// A call that another tab or another device carries, which you can still end from here.
export function OtherCall(props: OtherCallProps): ReactNode {
  const call = props.call;
  const hangUp = useCallsChange('calls.hang-up', call);
  const change = hangUp.change;

  return (
    <section aria-label="Call elsewhere" className={pageStyles.stack}>
      <p>
        {call.isHere
          ? 'The call is in another tab of this browser.'
          : 'A call is running on another device.'}
      </p>
      <button
        className={pageStyles.button}
        disabled={change.isPending}
        onClick={() => {
          change.mutate({ callID: call.callID });
        }}
        type="button"
      >
        Hang up
      </button>
      <PressWait press={hangUp.press} />
      {change.isError ? (
        <p role="alert">{describePressError('The call did not end.', change.error)}</p>
      ) : null}
    </section>
  );
}
