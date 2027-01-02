import { Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { CallStrip } from './call-strip.tsx';
import { CallTime } from './call-time.tsx';
import type { RunningCall } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

interface OtherCallProps {
  readonly agentName: string | undefined;
  readonly call: RunningCall;
}

// A call that another tab or another device carries, which you can still end from here.
export function OtherCall(props: OtherCallProps): ReactNode {
  const call = props.call;
  const hangUp = useCallsChange('calls.hang-up', call);
  const change = hangUp.change;

  return (
    <CallStrip
      actions={
        <>
          <Pressable
            disabled={change.isPending}
            kind="pink"
            label="Hang up"
            onClick={() => {
              change.mutate({ callID: call.callID });
            }}
            size="medium"
          />
          <PressWait press={hangUp.press} />
          <PressError error={change.error}>The call did not end.</PressError>
        </>
      }
      label="Call elsewhere"
      title={`Call with ${props.agentName ?? 'nixie'}`}
    >
      {call.startedAtMs === null ? null : <CallTime startedAtMs={call.startedAtMs} />}
      <p>
        {call.isHere
          ? 'The call is in another tab of this browser.'
          : 'A call is running on another device.'}
      </p>
    </CallStrip>
  );
}
