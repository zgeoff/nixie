import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import type { PressWaitProps } from '../../system/act/press-wait.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';

interface ChangeStatusProps {
  readonly change: PressWaitProps & { readonly error: unknown };
}

// What a change of a moment waits for, and why it did not save.
export function ChangeStatus(props: ChangeStatusProps): ReactNode {
  return (
    <>
      <PressWait press={props.change.press} />
      <PressError error={props.change.error}>The change did not save.</PressError>
    </>
  );
}
