import { ConfirmDialog, Pressable } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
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
        <ConfirmDialog
          cancelLabel="Keep"
          confirmLabel="Remove it"
          heading="Remove the client?"
          isDisabled={remove.isPending || props.disabled}
          isPending={remove.isPending && remove.press.openSheet === null}
          onCancel={keep}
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
          status={
            <>
              <PressWait press={remove.press} />
              <PressError error={remove.error}>The client was not removed.</PressError>
            </>
          }
        >
          nixie will erase the secret for {props.setup.clientID}. Save a client to connect another
          account.
        </ConfirmDialog>
      ) : null}
    </>
  );
}
