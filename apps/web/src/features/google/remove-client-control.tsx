import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { GoogleSetup } from './types.ts';
import { useGoogleChange } from './use-google-change.ts';

export interface RemoveClientControlProps {
  readonly setup: GoogleSetup;
}

export function RemoveClientControl(props: RemoveClientControlProps): ReactNode {
  const [isOpen, setOpen] = useState(false);
  const remove = useGoogleChange('google.remove-client', props.setup);

  return (
    <>
      {isOpen ? (
        <div aria-label="Remove the client" className={pageStyles.confirmation} role="group">
          <span>
            Remove the client? nixie erases its secret, and you can't connect an account until you
            save a client again.
          </span>
          <button
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate(
                {},
                {
                  onSuccess: () => {
                    setOpen(false);
                  },
                },
              );
            }}
            type="button"
          >
            Remove it
          </button>
          <button
            disabled={remove.isPending}
            onClick={() => {
              setOpen(false);

              remove.reset();
            }}
            type="button"
          >
            Keep
          </button>
        </div>
      ) : (
        <button
          className={pageStyles.button}
          onClick={() => {
            setOpen(true);
          }}
          type="button"
        >
          Remove the client
        </button>
      )}
      <PressWait press={remove.press} />
      {remove.error === null ? null : (
        <p role="alert">{describePressError('The client was not removed.', remove.error)}</p>
      )}
    </>
  );
}
