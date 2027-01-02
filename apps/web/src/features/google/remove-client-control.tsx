import type { ReactNode } from 'react';
import { useRef } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { GoogleSetup } from './types.ts';
import { useGoogleChange } from './use-google-change.ts';

export interface RemoveClientControlProps {
  readonly setup: GoogleSetup;
  readonly disabled: boolean;
  readonly isOpen: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function RemoveClientControl(props: RemoveClientControlProps): ReactNode {
  const trigger = useRef<HTMLButtonElement>(null);
  const remove = useGoogleChange('google.remove-client', props.setup);

  return (
    <>
      <Pressable
        ref={trigger}
        kind="plain"
        size="medium"
        label="Remove the client"
        disabled={props.disabled}
        aria-expanded={props.isOpen}
        onClick={() => {
          props.onOpenChange(true);
        }}
      />
      {props.isOpen ? (
        <div aria-label="Remove the client" className={pageStyles.stack} role="group">
          <p>
            Remove {props.setup.clientID}? nixie erases its secret. You can connect an account again
            once you save a client.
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
            onCancel={() => {
              props.onOpenChange(false);
              remove.reset();
              trigger.current?.focus();
            }}
          />
        </div>
      ) : null}
      <PressWait press={remove.press} />
      {remove.error === null ? null : (
        <p role="alert">{describePressError('The client was not removed.', remove.error)}</p>
      )}
    </>
  );
}
