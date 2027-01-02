import { ConfirmDialog, FactList, Pressable, Section } from '@heynixie/design-system';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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

  const facts = [
    { label: 'Address', value: mailbox.address },
    { label: 'Connected', value: <ShownTime atMs={mailbox.connectedAtMs} /> },
    {
      label: 'Token fingerprint',
      value: mailbox.tokenFingerprint === null ? null : <code>{mailbox.tokenFingerprint}</code>,
    },
  ].filter((fact) => fact.value !== null);

  return (
    <Section
      actions={
        <Pressable
          disabled={props.isDisabled || disconnect.isPending}
          kind="plain"
          label="Disconnect"
          onClick={() => {
            setOpen(true);
          }}
          size="medium"
        />
      }
      title="Fastmail"
    >
      <FactList facts={facts} />
      {isOpen ? (
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Disconnect it"
          heading="Disconnect the mailbox?"
          isDisabled={props.isDisabled || disconnect.isPending}
          isPending={disconnect.isPending && press.openSheet === null}
          onCancel={close}
          onConfirm={() => {
            disconnect.mutate();
          }}
          status={
            <>
              <PressWait press={press} />
              <PressError error={disconnect.error}>It did not disconnect.</PressError>
            </>
          }
        >
          <p>
            nixie will stop sending and receiving as <strong>{mailbox.address}</strong>. Saved mail
            stays.
          </p>
          <p>
            Reconnect this address to resume sending. Queued mail expires after 24 hours or if you
            connect a different address.
          </p>
        </ConfirmDialog>
      ) : null}
    </Section>
  );
}
