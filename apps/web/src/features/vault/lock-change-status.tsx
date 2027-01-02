import { ErrorNote } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describeLockError } from './describe-lock-error.ts';
import type { LockChange } from './use-lock-change.ts';

interface LockChangeStatusProps {
  readonly error: unknown;
  readonly press: LockChange['press'];
}

// What a change of your locks waits for, and why it stopped.
export function LockChangeStatus(props: LockChangeStatusProps): ReactNode {
  return (
    <>
      <PressWait press={props.press} />
      {props.error === null ? null : <ErrorNote>{describeLockError(props.error)}</ErrorNote>}
    </>
  );
}
