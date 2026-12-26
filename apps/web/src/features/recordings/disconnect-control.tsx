import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { RecordingsRead } from './types.ts';

export interface DisconnectControlProps {
  readonly recordings: RecordingsRead;
}

// Erases the key that nixie keeps. The service still takes the key, so the page then says to end it
// there.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const recordings = props.recordings;
  const press = usePress('recordings.disconnect', recordings);
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: () => {
      setOpen(false);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  if (!recordings.isConnected) {
    return disconnect.isSuccess ? (
      <p role="status">
        nixie no longer has the key. It still works at {recordings.listener}, so end it there too.
      </p>
    ) : null;
  }

  return (
    <>
      {isOpen ? (
        <div
          aria-label={`Disconnect ${recordings.listener}`}
          className={pageStyles.confirmation}
          role="group"
        >
          <span>
            Erase the key for {recordings.listener}? nixie then takes no recordings until you save a
            key again.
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
              setOpen(false);

              disconnect.reset();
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
          Disconnect
        </button>
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </>
  );
}
