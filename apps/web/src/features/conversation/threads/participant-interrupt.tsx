import { Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressError } from '../../../system/act/press-error.tsx';
import { PressWait } from '../../../system/act/press-wait.tsx';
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
      <Pressable
        disabled={interrupt.press.state !== 'idle'}
        kind="plain"
        label={`Interrupt ${props.name}`}
        onClick={interrupt.interrupt}
        size="small"
      />
      <PressWait press={interrupt.press} />
      <PressError error={interrupt.error}>The interrupt did not finish.</PressError>
    </>
  );
}
