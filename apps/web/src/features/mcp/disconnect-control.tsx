import { ConfirmDialog } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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
    <ConfirmDialog
      cancelLabel="Keep"
      confirmLabel={disconnect.isPending ? 'Disconnecting…' : 'Disconnect it'}
      heading={`Disconnect ${server.name}?`}
      isDisabled={disconnect.isPending || hasChanged}
      isPending={disconnect.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        disconnect.mutate();
      }}
      status={
        <>
          {hasChanged ? (
            <p role="alert">
              This connection changed. Choose Keep and review the new address and settings before
              disconnecting.
            </p>
          ) : null}
          <PressWait press={press} />
          <PressError error={disconnect.error}>It did not disconnect.</PressError>
        </>
      }
    >
      <p>{server.url}</p>
      <p>
        Your agents will lose its tools and nixie will forget{' '}
        {server.access === 'key' ? 'the saved key' : 'your sign-in'}.
      </p>
    </ConfirmDialog>
  );
}
