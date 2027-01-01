import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ConnectForm } from './connect-form.tsx';

export interface ConnectedNumberProps {
  readonly number: string;
}

type OpenPart = 'none' | 'key' | 'disconnect';

// The number the assistant texts with, its new key, and its end.
export function ConnectedNumber(props: ConnectedNumberProps): ReactNode {
  const queryClient = useQueryClient();
  const press = usePress('texts.disconnect', props.number);
  const [open, setOpen] = useState<OpenPart>('none');

  const close = (): void => {
    setOpen('none');
  };

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: close,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('texts.read-number') }),
  });

  if (open === 'key') {
    return <ConnectForm number={props.number} onClosed={close} />;
  }

  return (
    <section aria-label="The assistant's number" className={pageStyles.stack}>
      <p className={css({ textStyle: 'listTitle', fontVariantNumeric: 'tabular-nums' })}>
        The assistant's number is {props.number}.
      </p>
      {open === 'disconnect' ? (
        <div aria-label="Disconnect the number" className={pageStyles.confirmation} role="group">
          <span>
            Disconnect {props.number}? nixie erases its key, and a text that waits to go out is not
            sent. The assistant can read the texts that arrived again once a number is connected.
            The number and its key stay at Twilio until you end them there.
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
              close();

              disconnect.reset();
            }}
            type="button"
          >
            Keep
          </button>
        </div>
      ) : (
        <div className={pageStyles.actions}>
          <button
            className={pageStyles.button}
            onClick={() => {
              setOpen('key');
            }}
            type="button"
          >
            Replace the key
          </button>
          <button
            className={pageStyles.button}
            onClick={() => {
              setOpen('disconnect');
            }}
            type="button"
          >
            Disconnect
          </button>
        </div>
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </section>
  );
}
