import { ReadFailure } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import type { useThreadSummary } from './use-thread-summary.ts';

interface HomeTitleProblemProps {
  readonly read: Pick<ReturnType<typeof useThreadSummary>, 'isFetching' | 'refetch'>;
}

export function HomeTitleProblem(props: HomeTitleProblemProps): ReactNode {
  return (
    <ReadFailure
      isRetrying={props.read.isFetching}
      onRetry={() => void props.read.refetch()}
      size="inline"
    >
      The title did not load.
    </ReadFailure>
  );
}
