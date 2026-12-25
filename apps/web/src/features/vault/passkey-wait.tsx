import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import type { PressWaitProps } from '../../system/act/press-wait.tsx';

// Says that a press waits for your passkey, which opens something here and gives nixie nothing.
export function PasskeyWait(props: PressWaitProps): ReactNode {
  return props.press.state === 'waiting-for-tap' && props.press.openSheet === null ? (
    <p role="status">Waiting for your passkey…</p>
  ) : (
    <PressWait press={props.press} />
  );
}
