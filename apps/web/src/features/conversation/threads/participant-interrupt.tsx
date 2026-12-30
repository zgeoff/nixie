import type { ReactNode } from 'react';
import { PressWait } from '../../../system/act/press-wait.tsx';
import { describePressError } from '../../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import type { InboxID } from '../../../system/types.ts';
import { useInterrupt } from '../controls/use-interrupt.ts';

interface ParticipantInterruptProps {
  readonly inboxID: InboxID;
  readonly name: string;
  readonly turnID: unknown;
}

export function ParticipantInterrupt(props: ParticipantInterruptProps): ReactNode {
  const interrupt = useInterrupt(props.turnID, props.inboxID);

  return (
    <>
      <button
        className={pageStyles.button}
        disabled={interrupt.press.state !== 'idle'}
        onClick={interrupt.interrupt}
        type="button"
      >
        Interrupt {props.name}
      </button>
      <PressWait press={interrupt.press} />
      {interrupt.error === null ? null : (
        <span role="alert">
          {describePressError('The interrupt did not finish.', interrupt.error)}
        </span>
      )}
    </>
  );
}
