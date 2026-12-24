import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ShownServer } from './types.ts';

export interface DisconnectControlProps {
  readonly server: ShownServer;
}

// Takes the server and its tools away once you confirm it, because the key goes too.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const server = props.server;
  const press = usePress('mcp.disconnect', server);
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, { server: server.name }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mcp.list-servers') }),
  });

  return (
    <>
      {isOpen ? (
        <div
          aria-label={`Disconnect ${server.name}`}
          className={pageStyles.confirmation}
          role="group"
        >
          <span>
            Disconnect {server.name}? Its tools go, and nixie drops its{' '}
            {server.signIn === null ? 'key' : 'sign-in'}.
          </span>
          <button
            disabled={disconnect.isPending}
            onClick={() => {
              disconnect.mutate();
            }}
            type="button"
          >
            Disconnect it
          </button>
          <button
            disabled={disconnect.isPending}
            onClick={() => {
              setOpen(false);

              disconnect.reset();
            }}
            type="button"
          >
            Keep
          </button>
        </div>
      ) : (
        <button
          className={pageStyles.button}
          onClick={() => {
            setOpen(true);
          }}
          type="button"
        >
          Disconnect
        </button>
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </>
  );
}
