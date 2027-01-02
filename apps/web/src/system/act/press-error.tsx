import { errorWordsStyles } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { describePressError } from '../errors/describe-press-error.ts';

export interface PressErrorProps {
  // null or undefined while nothing failed
  readonly error: unknown;

  // what did not happen, such as: The group was not added.
  readonly children: string;
}

// Says why a press failed.
export function PressError(props: PressErrorProps): ReactNode {
  return props.error === null || props.error === undefined ? null : (
    <p className={errorWordsStyles} role="alert">
      {describePressError(props.children, props.error)}
    </p>
  );
}
