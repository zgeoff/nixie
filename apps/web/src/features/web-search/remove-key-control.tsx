import type { ReactNode } from 'react';
import { useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { Connection } from './types.ts';
import { useConnectionChange } from './use-connection-change.ts';

export interface RemoveKeyControlProps {
  readonly connection: Connection;
}

export function RemoveKeyControl(props: RemoveKeyControlProps): ReactNode {
  const connection = props.connection;
  const [isOpen, setOpen] = useState(false);

  const remove = useConnectionChange('web.disconnect', connection, () => {
    setOpen(false);
  });

  return (
    <>
      {isOpen ? (
        <div aria-label="Remove the key" className={pageStyles.confirmation} role="group">
          <span>
            Remove the key? nixie can't search the web until you save another. The key still works
            at {connection.provider}, so end it there too.
          </span>
          <button
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate({});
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
          Remove the key
        </button>
      )}
      <PressWait press={remove.press} />
      {remove.error === null ? null : (
        <p role="alert">{describePressError('The key was not removed.', remove.error)}</p>
      )}
    </>
  );
}
