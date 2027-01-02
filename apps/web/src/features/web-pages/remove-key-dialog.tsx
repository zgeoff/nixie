import { ConfirmDialog } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import type { Connection } from './types.ts';

interface RemoveKeyDialogProps {
  readonly connection: Connection;
  readonly onClose: () => void;
}

export function RemoveKeyDialog(props: RemoveKeyDialogProps): ReactNode {
  const connection = props.connection;
  const press = usePress('web.disconnect', connection);
  const queryClient = useQueryClient();

  const remove = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: props.onClose,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('web.connection') }),
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel="Remove it"
      heading="Remove the key?"
      isDisabled={remove.isPending}
      isPending={remove.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        remove.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          <PressError error={remove.error}>The key was not removed.</PressError>
        </>
      }
    >
      Web search stops until you save another {connection.provider} key.
    </ConfirmDialog>
  );
}
