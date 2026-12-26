import type { ReactNode } from 'react';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface ReadProblemProps {
  // such as: The spending did not load.
  readonly sentence: string;
  readonly error: Error;
  readonly onRetry: () => void;
}

export function ReadProblem(props: ReadProblemProps): ReactNode {
  return (
    <p role="alert">
      {props.sentence} {describeRequestError(props.error)}{' '}
      <button className={pageStyles.button} onClick={props.onRetry} type="button">
        Load it again
      </button>
    </p>
  );
}
