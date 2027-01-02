import { ConfirmDialog } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';

interface DisconnectDialogProps {
  readonly number: string;
  readonly onClose: () => void;
}

export function DisconnectDialog(props: DisconnectDialogProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('texts.disconnect', props.number);

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: props.onClose,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.read-number') }),
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel="Disconnect it"
      heading={`Disconnect ${props.number}?`}
      isDisabled={disconnect.isPending}
      isPending={disconnect.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        disconnect.mutate();
      }}
      status={
        <>
          <PressWait press={press} />
          <PressError error={disconnect.error}>It did not disconnect.</PressError>
        </>
      }
    >
      nixie will erase the key and stop sending queued texts. You can read past texts again after
      connecting a number.
    </ConfirmDialog>
  );
}
