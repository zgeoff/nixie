import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ShownServer } from './types.ts';

export interface DisconnectControlProps {
  readonly server: ShownServer;
}

// Takes the server and its tools away once you confirm it, because its sign-in goes too.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const server = props.server;
  const press = usePress('mcp.disconnect', server);
  const queryClient = useQueryClient();
  const [confirmation, setConfirmation] = useState<'initial' | 'open' | 'closed'>('initial');

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, { server: server.name }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mcp.list-servers') }),
  });

  return (
    <>
      {confirmation === 'open' ? (
        <div
          aria-label={`Disconnect ${server.name}`}
          className={pageStyles.confirmation}
          role="group"
        >
          <span>
            Disconnect {server.name}? Your agents will lose its tools and nixie will forget{' '}
            {server.access === 'key' ? 'the saved key' : 'your sign-in'}.
          </span>
          <ConfirmButtons
            disabled={disconnect.isPending}
            pending={disconnect.isPending}
            confirmLabel={disconnect.isPending ? 'Disconnecting…' : 'Disconnect it'}
            cancelLabel="Keep"
            onConfirm={() => {
              disconnect.mutate();
            }}
            onCancel={() => {
              setConfirmation('closed');

              disconnect.reset();
            }}
          />
        </div>
      ) : (
        <Pressable
          size="small"
          kind="plain"
          label="Disconnect"
          autoFocus={confirmation === 'closed'}
          onClick={() => {
            setConfirmation('open');
          }}
        />
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </>
  );
}
