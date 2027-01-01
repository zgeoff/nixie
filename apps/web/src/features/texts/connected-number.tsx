import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ConnectForm } from './connect-form.tsx';

export interface ConnectedNumberProps {
  readonly number: string | null;
}

type OpenPart = 'none' | 'key' | { disconnect: string } | 'cancelled' | 'kept';

// The number the assistant texts with, its new key, and its end.
export function ConnectedNumber(props: ConnectedNumberProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('texts.disconnect', props.number);
  const [open, setOpen] = useState<OpenPart>('none');

  const close = (): void => {
    setOpen('cancelled');
  };

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: () => {
      setOpen('none');
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.read-number') }),
  });

  const number = props.number;
  const isEditing = open === 'key' || number === null;
  const isConfirming = typeof open === 'object';

  if (isConfirming && number !== open.disconnect) {
    setOpen('none');
  }

  return (
    <section aria-label="The assistant's number" className={pageStyles.stack}>
      {number === null ? null : (
        <div className={pageStyles.actions}>
          <h2 className={css({ textStyle: 'listTitle', fontVariantNumeric: 'tabular-nums' })}>
            {props.number}
          </h2>
          <span className={pageStyles.muted}>Connected to Twilio</span>
        </div>
      )}
      {isEditing ? (
        <ConnectForm
          {...(number === null ? {} : { number })}
          onEdit={() => {
            setOpen('key');
          }}
          onClosed={close}
        />
      ) : null}
      {isConfirming ? (
        <div aria-label="Disconnect the number" className={pageStyles.stack} role="group">
          <p className={css({ textStyle: 'reason', maxWidth: '65ch' })}>
            Disconnect {props.number}? nixie erases its key and won’t send waiting texts. The
            assistant can read previous texts again once you connect a number. You’ll still have the
            number and its key at Twilio until you cancel them there.
          </p>
          <ConfirmButtons
            confirmLabel="Disconnect it"
            cancelLabel="Keep"
            disabled={disconnect.isPending}
            pending={disconnect.isPending}
            onConfirm={() => {
              disconnect.mutate();
            }}
            onCancel={() => {
              setOpen('kept');

              disconnect.reset();
            }}
          />
        </div>
      ) : null}
      {number !== null && !isEditing && !isConfirming ? (
        <div className={pageStyles.actions}>
          <Pressable
            kind="plain"
            size="medium"
            label="Replace the key"
            autoFocus={open === 'cancelled'}
            disabled={disconnect.isPending}
            onClick={() => {
              setOpen('key');
            }}
          />
          <Pressable
            kind="plain"
            size="medium"
            label="Disconnect"
            autoFocus={open === 'kept'}
            disabled={disconnect.isPending}
            onClick={() => {
              setOpen({ disconnect: number });
            }}
          />
        </div>
      ) : null}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </section>
  );
}
