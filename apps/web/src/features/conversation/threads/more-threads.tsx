import { LoadMore } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { describeRequestError } from '../../../system/errors/describe-request-error.ts';
import type { useThreadList } from './use-thread-list.ts';

interface MoreThreadsProps {
  readonly label: string;
  readonly threads: ReturnType<typeof useThreadList>['threads'];
}

// The end of a list of threads. After a failure it asks for the page that failed.
export function MoreThreads(props: MoreThreadsProps): ReactNode {
  const threads = props.threads;

  return threads.hasNextPage ? (
    <LoadMore
      failure={
        threads.isFetchNextPageError
          ? `More threads did not load. ${describeRequestError(threads.error)}`
          : undefined
      }
      isLoading={threads.isFetchingNextPage || threads.isPlaceholderData}
      label={props.label}
      onLoad={() => {
        void threads.fetchNextPage();
      }}
    />
  ) : null;
}
