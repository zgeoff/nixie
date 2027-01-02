import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { hasConnectionChanged } from './has-connection-changed.ts';
import type { ShownServer } from './types.ts';

export interface DisconnectControlProps {
  readonly onClose: () => void;
  readonly server: ShownServer;
}

// Takes the server and its tools away once you confirm it, because its sign-in goes too.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const [server] = useState(props.server);
  const hasChanged = hasConnectionChanged(server, props.server);
  const press = usePress('mcp.disconnect', server);
  const queryClient = useQueryClient();

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, { server: server.name }),
    onSuccess: props.onClose,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mcp.list-servers') }),
  });

  return (
    <ConfirmationDialog
      heading={`Disconnect ${server.name}?`}
      onDismiss={disconnect.isPending ? null : props.onClose}
    >
      <p className={pageStyles.muted}>{server.url}</p>
      <p>
        Your agents will lose its tools and nixie will forget{' '}
        {server.access === 'key' ? 'the saved key' : 'your sign-in'}.
      </p>
      {hasChanged ? (
        <p role="alert">
          This connection changed. Choose Keep and review the new address and settings before
          disconnecting.
        </p>
      ) : null}
      <ConfirmButtons
        disabled={disconnect.isPending || hasChanged}
        pending={disconnect.isPending}
        confirmLabel={disconnect.isPending ? 'Disconnecting…' : 'Disconnect it'}
        cancelLabel="Keep"
        onConfirm={() => {
          disconnect.mutate();
        }}
        onCancel={props.onClose}
      />
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </ConfirmationDialog>
  );
}
