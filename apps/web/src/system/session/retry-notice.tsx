import { css } from '@heynixie/design-system/css';
import type { ReactNode } from 'react';
import { useReachFailure } from './use-reach-failure.ts';

const notice = css({
  borderBottomWidth: '1px',
  fontSize: 'sm',
  paddingBlock: '2',
  paddingInline: '4',
  textAlign: 'center',
});

// Says why a page waits while nixie stops or restarts, since its reads try again with no word.
export function RetryNotice(): ReactNode {
  const failure = useReachFailure();

  if (failure === null) {
    return null;
  }

  return (
    <p className={notice} role="status">
      {failure === 'stopped' ? 'nixie is stopping or restarting.' : 'nixie is out of reach.'} This
      browser stays signed in and tries again by itself.
    </p>
  );
}
