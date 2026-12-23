import type { ReactNode } from 'react';
import type { Press } from './types.ts';

export interface PressWaitProps {
  readonly state: Press<never>['state'];
}

// Says that a press got no answer yet and goes out again by itself.
export function PressWait(props: PressWaitProps): ReactNode {
  return props.state === 'retrying' ? (
    <p role="status">nixie has not answered. Trying again…</p>
  ) : null;
}
