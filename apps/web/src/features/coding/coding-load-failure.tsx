import type { ReactNode } from 'react';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';

export interface CodingLoadFailureProps {
  // what did not load, such as: The session did not load.
  readonly sentence: string;
  readonly error: Error;
  readonly onRetry: () => void;
}

// Says that a read failed and why, with the button that reads it again.
export function CodingLoadFailure(props: CodingLoadFailureProps): ReactNode {
  return (
    <div className={pageStyles.stack}>
      <p role="alert">
        {props.sentence} {describeRequestError(props.error)}
      </p>
      <div>
        <Pressable label="Load it again" kind="plain" size="small" onClick={props.onRetry} />
      </div>
    </div>
  );
}
