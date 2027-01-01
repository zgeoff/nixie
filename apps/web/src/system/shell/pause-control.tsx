import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { Pressable } from '../design/pressable/pressable.tsx';
import { describePressError } from '../errors/describe-press-error.ts';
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
          kind="plain"
          label="Pause nixie"
          size="small"
          disabled={pause.isPending}
          onClick={() => {
            pause.mutate();
          }}
          type="button"
        />
      </div>
      <PressWait press={press} />
      {pause.isError ? (
        <p role="alert">{describePressError('The pause did not finish.', pause.error)}</p>
      ) : null}
    </>
  );
}
