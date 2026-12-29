import type { InputOf, OutputOf } from '@heynixie/contract';
import type { UseMutationResult } from '@tanstack/react-query';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { runForValue } from '../../system/act/run-for-value.ts';
import type { Press } from '../../system/act/types.ts';
import { usePress } from '../../system/act/use-press.ts';

type EditInput = InputOf<'instructions.edit'>;

export interface InstructionsEdit {
  readonly press: Press<'instructions.edit'>;
  readonly edit: UseMutationResult<OutputOf<'instructions.edit'>, Error, EditInput>;
}

// One button that changes a text. Whatever came of it, the page reads the prompts again.
export function useInstructionsEdit(
  version: number | null,
  onDone: (version: number) => void,
): InstructionsEdit {
  const queryClient = useQueryClient();
  const press = usePress('instructions.edit', version);

  const edit = useMutation({
    mutationFn: (input: EditInput) => runForValue(press, input),
    onSuccess: (result) => {
      onDone(result.version);
    },
    onSettled: () =>
      Promise.all(
        (
          [
            'instructions.list',
            'instructions.read',
            'instructions.versions',
            'instructions.render',
          ] as const
        ).map((name) => queryClient.invalidateQueries({ queryKey: buildOperationKey(name) })),
      ),
  });

  return { press, edit };
}
