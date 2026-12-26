import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ShownProvider } from './types.ts';

export interface DisconnectControlProps {
  readonly provider: ShownProvider;
}

// Removes what nixie keeps for the provider. No provider takes a word from nixie that a key ended,
// so the page then says to end it there.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const provider = props.provider;
  const press = usePress('models.disconnect', provider);
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, { provider: provider.id }),
    onSuccess: () => {
      setOpen(false);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('models.read') }),
  });

  if (provider.fingerprint === null) {
    return disconnect.isSuccess ? (
      <p role="status">
        nixie no longer has it. It still works at {provider.name}, so end it there too.
      </p>
    ) : null;
  }

  return (
    <>
      {isOpen ? (
        <div
          aria-label={`Disconnect ${provider.name}`}
          className={pageStyles.confirmation}
          role="group"
        >
          <span>
            Disconnect {provider.name}? What runs on it waits until you connect it again or choose
            another model.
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
