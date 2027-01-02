import { ReadFailure } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { describeRequestError } from '../errors/describe-request-error.ts';

export interface ReadProblemProps {
  readonly read: {
    readonly isError: boolean;
    readonly isFetching: boolean;
    readonly error: unknown;
    readonly refetch: () => unknown;
  };

  // what did not load, such as: The models did not load.
  readonly children: string;

  // whether the rows on screen answer a filter or a phrase from before the one that failed
  readonly showsEarlier?: boolean;
}

// Says why a read failed, with a button that reads again. It draws nothing while the read is fine.
export function ReadProblem(props: ReadProblemProps): ReactNode {
  const read = props.read;

  return read.isError ? (
    <ReadFailure
      isRetrying={read.isFetching}
      onRetry={() => {
        read.refetch();
      }}
      reason={describeRequestError(read.error)}
    >
      {props.showsEarlier === true
        ? `${props.children} These are still the earlier results.`
        : props.children}
    </ReadFailure>
  ) : null;
}
