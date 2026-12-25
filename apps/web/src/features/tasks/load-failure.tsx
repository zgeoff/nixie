import type { ReactNode } from 'react';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface LoadFailureProps {
  // what did not load, such as: The task did not load.
  readonly sentence: string;
  readonly error: Error;
  readonly onRetry: () => void;
}

// Says that a read failed and why, with the button that reads it again.
export function LoadFailure(props: LoadFailureProps): ReactNode {
  return (
    <p role="alert">
      {props.sentence} {describeRequestError(props.error)}{' '}
      <button className={pageStyles.button} onClick={props.onRetry} type="button">
        Load it again
      </button>
    </p>
  );
}
