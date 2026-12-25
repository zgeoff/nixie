import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { ConnectForm } from './connect-form.tsx';
import type { Mailbox } from './types.ts';

export interface ConnectedMailboxProps {
  readonly mailbox: Mailbox;
}

type OpenPart = 'none' | 'token' | 'disconnect';

// The assistant's mailbox, its new token, and its end.
export function ConnectedMailbox(props: ConnectedMailboxProps): ReactNode {
  const mailbox = props.mailbox;
  const queryClient = useQueryClient();
  const press = usePress('mail.disconnect', mailbox.mailboxID);
  const [open, setOpen] = useState<OpenPart>('none');

  const close = (): void => {
    setOpen('none');
  };

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: close,
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.read-mailbox') }),
  });

  if (open === 'token') {
    return <ConnectForm address={mailbox.address} onClosed={close} />;
  }

  return (
    <section aria-label="The assistant's mailbox" className={pageStyles.stack}>
      <p>The assistant's mailbox is {mailbox.address}.</p>
      <p className={pageStyles.muted}>
        Connected <ShownTime atMs={mailbox.connectedAtMs} />
        {mailbox.tokenFingerprint === null ? null : ` · token ${mailbox.tokenFingerprint}`}
      </p>
      {open === 'disconnect' ? (
        <div aria-label="Disconnect the mailbox" className={pageStyles.confirmation} role="group">
          <span>
            Disconnect {mailbox.address}? nixie erases its token. The mail stays here, and a mail
            that waits to go out waits until you connect this address again. The token works at
            Fastmail until you end it there.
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
              setOpen('token');
            }}
            type="button"
          >
            Replace the token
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
