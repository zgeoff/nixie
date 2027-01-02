import { ConfirmDialog } from '@heynixie/design-system';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { PressFeedback } from './press-feedback.tsx';
import type { ShownConnection } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';
import { useStopEnds } from './use-stop-ends.ts';

interface DisconnectDialogProps {
  readonly account: ShownConnection;
  readonly onClose: () => void;
  readonly onDisconnected: () => void;
}

export function DisconnectDialog(props: DisconnectDialogProps): ReactNode {
  const account = props.account;
  const press = usePress('models.disconnect', account);
  const ends = useStopEnds(account.connectionID, account.permissions);
  const refresh = useAccountRefresh();

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, { connectionID: account.connectionID }),
    onSuccess: props.onDisconnected,
    onSettled: refresh,
  });

  return (
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel="Disconnect"
      heading={`Disconnect ${account.label}?`}
      isDisabled={disconnect.isPending}
      isPending={disconnect.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        disconnect.mutate();
      }}
      status={
        <PressFeedback error={disconnect.error} press={press} waiting="Disconnecting it">
          It did not disconnect.
        </PressFeedback>
      }
    >
      You can’t undo this. It stops every use of the account and every request that waits for it.
      Each model that ran on it needs another account.
      {ends === null ? null : <strong> It also ends {ends}.</strong>}
    </ConfirmDialog>
  );
}
