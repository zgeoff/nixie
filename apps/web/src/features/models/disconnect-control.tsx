import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { TextAction } from '../../system/design/text-action/text-action.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ShownConnection, ShownProvider } from './types.ts';
import { useAccountRefresh } from './use-account-refresh.ts';

export interface DisconnectControlProps {
  readonly provider: ShownProvider;
  readonly account: ShownConnection;
  readonly onDisconnected: (message: string) => void;
}

// Removes what nixie keeps for the provider. No provider takes a word from nixie that a key ended,
// so the page then says to end it there.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const provider = props.provider;
  const press = usePress('models.disconnect', props.account);
  const refresh = useAccountRefresh();
  const [confirmation, setConfirmation] = useState<'initial' | 'open' | 'cancelled'>('initial');

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, { connectionID: props.account.connectionID }),
    onSuccess: () => {
      setConfirmation('initial');

      props.onDisconnected(
        `${props.account.label} disconnected. ${provider.connect === 'paste' ? `End the key at ${provider.name} if you no longer need it.` : 'Choose another account for the models that used it.'}`,
      );
    },
    onSettled: refresh,
  });

  return (
    <>
      {confirmation === 'open' ? (
        <div
          aria-label={`Disconnect ${props.account.label}`}
          className={pageStyles.confirmation}
          role="group"
        >
          <span>
            Disconnect {props.account.label} permanently? This stops all its uses and waiting
            requests. Choose another account for each model that used it.
          </span>
          <ConfirmButtons
            disabled={disconnect.isPending}
            pending={disconnect.isPending}
            confirmLabel="Disconnect it"
            cancelLabel="Keep"
            onConfirm={() => {
              disconnect.mutate();
            }}
            onCancel={() => {
              setConfirmation('cancelled');

              disconnect.reset();
            }}
          />
        </div>
      ) : (
        <TextAction
          aria-description={props.account.label}
          autoFocus={confirmation === 'cancelled'}
          onClick={() => {
            setConfirmation('open');
          }}
          size="note"
        >
          Disconnect
        </TextAction>
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </>
  );
}
