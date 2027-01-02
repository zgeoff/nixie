import type { ReactNode } from 'react';
import { ReadFailure, Stack } from '../../src/index.ts';

export default function ReadFailureSection(): ReactNode {
  return (
    <Stack>
      <ReadFailure onRetry={() => {}} reason="nixie did not answer.">
        The beds did not load.
      </ReadFailure>
      <ReadFailure isRetrying onRetry={() => {}}>
        The weather did not load.
      </ReadFailure>
      <ReadFailure>The old plan did not load.</ReadFailure>
      <ReadFailure onRetry={() => {}} retryLabel="Load it again" size="inline">
        The picture did not load.
      </ReadFailure>
    </Stack>
  );
}
