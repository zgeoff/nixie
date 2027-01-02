import type { OutputOf } from '@heynixie/contract';
import { Pressable } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { PressError } from '../act/press-error.tsx';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { pickPause } from './pick-pause.ts';

export interface PauseControlProps {
  readonly holds: OutputOf<'kernel.status'>['holds'];
  readonly onPaused?: () => void;
}

// Pauses nixie. It shows only while nixie runs, because the banner of a pause offers the way back.
export function PauseControl(props: PauseControlProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('kernel.pause', props.holds);

  const pause = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: buildOperationKey('kernel.status') });

      props.onPaused?.();
    },
  });

  if (pickPause(props.holds) !== null) {
    return null;
  }

  return (
    <>
      <div>
        <Pressable
          aria-label="Pause nixie"
          icon="pause"
          kind="plain"
          shape="round"
          size="small"
          title="Pause nixie"
          disabled={pause.isPending}
          onClick={() => {
            pause.mutate();
          }}
          type="button"
        />
      </div>
      <PressWait press={press} />
      <PressError error={pause.error}>The pause did not finish.</PressError>
    </>
  );
}
