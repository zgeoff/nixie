import type { ReactNode } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import type { GoogleSetup } from './types.ts';
import { useGoogleChange } from './use-google-change.ts';

export interface RemoveClientControlProps {
  readonly setup: GoogleSetup;
  readonly disabled: boolean;
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function RemoveClientControl(props: RemoveClientControlProps): ReactNode {
  const remove = useGoogleChange('google.remove-client', props.setup);

  const keep = () => {
    props.onOpenChange(false);
    remove.reset();
  };

  return (
    <>
      <Pressable
        kind="plain"
        size="medium"
        label="Remove the client"
        disabled={props.disabled}
        aria-haspopup="dialog"
        onClick={() => {
          props.onOpenChange(true);
        }}
      />
      {props.isOpen ? (
        <ConfirmationDialog heading="Remove the client?" onDismiss={remove.isPending ? null : keep}>
          <p>
            nixie will erase the secret for {props.setup.clientID}. Save a client to connect another
            account.
          </p>
          <ConfirmButtons
            pending={remove.isPending}
            disabled={remove.isPending || props.disabled}
            confirmLabel="Remove it"
            cancelLabel="Keep"
            onConfirm={() => {
              remove.mutate(
                {},
                {
                  onSuccess: () => {
                    props.onOpenChange(false);
                  },
                },
              );
            }}
            onCancel={keep}
          />
          <PressWait press={remove.press} />
          {remove.error === null ? null : (
            <p role="alert">{describePressError('The client was not removed.', remove.error)}</p>
          )}
        </ConfirmationDialog>
      ) : null}
    </>
  );
}
