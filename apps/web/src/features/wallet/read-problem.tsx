import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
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
    <div className={pageStyles.actions}>
      <p role="alert">
        {props.sentence} {describeRequestError(props.error)}
      </p>
      <Pressable label="Load it again" size="small" kind="plain" onClick={props.onRetry} />
    </div>
  );
}
