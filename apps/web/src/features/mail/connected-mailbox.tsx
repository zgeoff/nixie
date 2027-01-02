import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import type { Mailbox } from './types.ts';

export interface ConnectedMailboxProps {
  readonly isDisabled: boolean;
  readonly mailbox: Mailbox;
}

// The assistant's mailbox, and its end.
export function ConnectedMailbox(props: ConnectedMailboxProps): ReactNode {
  const mailbox = props.mailbox;
  const queryClient = useQueryClient();
  const press = usePress('mail.disconnect', mailbox);
  const [isOpen, setOpen] = useState(false);

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: () => {
      setOpen(false);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mail.read-mailbox') }),
  });

  return (
    <section aria-label="The assistant's mailbox" className={pageStyles.stack}>
      <div>
        <h2 className={pageStyles.subheading}>Fastmail</h2>
        <p>The assistant's mailbox is {mailbox.address}.</p>
        <p className={pageStyles.muted}>
          Connected <ShownTime atMs={mailbox.connectedAtMs} />
          {mailbox.tokenFingerprint === null ? null : ` · token ${mailbox.tokenFingerprint}`}
        </p>
      </div>
      <p>nixie picks up new mail and can send mail from this address.</p>
      {isOpen ? (
        <div aria-label="Disconnect the mailbox" className={pageStyles.stack} role="group">
          <p>
            Disconnect {mailbox.address}? nixie erases its copy of the token and keeps the mail.
            Reconnect this address to resume sending. Queued mail expires after 24 hours or if you
            connect a different address.
          </p>
          <p>The token still works at Fastmail until you revoke it there.</p>
          <div className={pageStyles.actions}>
            <Pressable
              disabled={props.isDisabled || disconnect.isPending}
              onClick={() => {
                disconnect.mutate();
              }}
              kind="pink"
              size="small"
              label={disconnect.isPending ? 'Disconnecting…' : 'Disconnect it'}
            />
            <Pressable
              disabled={disconnect.isPending}
              onClick={() => {
                setOpen(false);

                disconnect.reset();
              }}
              kind="plain"
              size="small"
              label="Keep"
            />
          </div>
        </div>
      ) : (
        <Pressable
          kind="plain"
          size="small"
          label="Disconnect"
          disabled={props.isDisabled || disconnect.isPending}
          onClick={() => {
            setOpen(true);
          }}
        />
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </section>
  );
}
