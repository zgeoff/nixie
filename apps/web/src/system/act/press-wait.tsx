import { Loading, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { Press } from './types.ts';

export interface PressWaitProps {
  readonly press: Pick<Press<never>, 'state' | 'openSheet'>;
}

// Says what a press waits for: an answer, while it goes out again by itself, or your passkey. When the
// browser opens the passkey sheet only in answer to a press, the button here is that press.
export function PressWait(props: PressWaitProps): ReactNode {
  const state = props.press.state;
  const openSheet = props.press.openSheet;

  if (state === 'retrying') {
    return <Loading>nixie has not answered. Trying again…</Loading>;
  }

  if (state !== 'waiting-for-tap') {
    return null;
  }

  return openSheet === null ? (
    <p role="status">This waits for your passkey.</p>
  ) : (
    <div>
      <Pressable kind="sky" label="Use your passkey" onClick={openSheet} size="small" />
    </div>
  );
}
