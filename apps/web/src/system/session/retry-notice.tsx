import type { ReactNode } from 'react';
import { PageNotice } from '../shell/page-notice.tsx';
import { useReachFailure } from './use-reach-failure.ts';

// Says why a page waits while nixie stops or restarts, since its reads try again with no word.
export function RetryNotice(): ReactNode {
  const failure = useReachFailure();

  return failure === null ? null : (
    <PageNotice tone="yellow">
      <p role="status">
        {failure === 'stopped' ? 'nixie is stopping or restarting.' : 'nixie is out of reach.'} This
        browser stays signed in and tries again by itself.
      </p>
    </PageNotice>
  );
}
