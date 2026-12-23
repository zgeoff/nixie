import type { ReactNode } from 'react';
import { pageStyles } from '../shell/page-styles.ts';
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
    return <p role="status">nixie has not answered. Trying again…</p>;
  }

  if (state !== 'waiting-for-tap') {
    return null;
  }

  return openSheet === null ? (
    <p role="status">This gives nixie more freedom, so it waits for your passkey.</p>
  ) : (
    <button className={pageStyles.button} onClick={openSheet} type="button">
      Use your passkey
    </button>
  );
}
