import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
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

  const close = () => {
    setOpen(false);

    disconnect.reset();
  };

  return (
    <section aria-label="The assistant's mailbox" className={pageStyles.stack}>
      <div className={pageStyles.rowHeader}>
        <h2 className={pageStyles.subheading}>Fastmail</h2>
        <Pressable
          kind="plain"
          size="small"
          label="Disconnect"
          disabled={props.isDisabled || disconnect.isPending}
          onClick={() => {
            setOpen(true);
          }}
        />
      </div>
      <dl
        className={css({
          display: 'grid',
          gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'auto minmax(0,1fr)' },
          columnGap: '5',
          rowGap: '1',
          '& dt': { textStyle: 'noteStrong', color: 'text.muted' },
          '& dd': { paddingBottom: '2', overflowWrap: 'anywhere' },
        })}
      >
        <dt>Address</dt>
        <dd>{mailbox.address}</dd>
        <dt>Connected</dt>
        <dd>
          <ShownTime atMs={mailbox.connectedAtMs} />
        </dd>
        {mailbox.tokenFingerprint === null ? null : (
          <>
            <dt>Token fingerprint</dt>
            <dd>
              <code>{mailbox.tokenFingerprint}</code>
            </dd>
          </>
        )}
      </dl>
      {isOpen ? (
        <ConfirmationDialog
          heading="Disconnect the mailbox?"
          onDismiss={disconnect.isPending ? null : close}
        >
          <div role="group" aria-label="Disconnect the mailbox" className={pageStyles.stack}>
            <p>
              nixie will stop sending and receiving as <strong>{mailbox.address}</strong>. Saved
              mail stays.
            </p>
            <p>
              Reconnect this address to resume sending. Queued mail expires after 24 hours or if you
              connect a different address.
            </p>
            <ConfirmButtons
              confirmLabel="Disconnect it"
              cancelLabel="Keep"
              disabled={props.isDisabled || disconnect.isPending}
              pending={disconnect.isPending}
              onCancel={close}
              onConfirm={() => {
                disconnect.mutate();
              }}
            />
            <PressWait press={press} />
            {disconnect.isError ? (
              <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
            ) : null}
          </div>
        </ConfirmationDialog>
      ) : null}
    </section>
  );
}
