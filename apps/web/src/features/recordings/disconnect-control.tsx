import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { RecordingsRead } from './types.ts';

export interface DisconnectControlProps {
  readonly recordings: RecordingsRead;
  readonly onReplace: () => void;
  readonly cancelled: boolean;
}

// Erases the key that nixie keeps. The service still takes the key, so the page then says to end it
// there.
export function DisconnectControl(props: DisconnectControlProps): ReactNode {
  const recordings = props.recordings;
  const press = usePress('recordings.disconnect', recordings);
  const queryClient = useQueryClient();
  const [asked, setAsked] = useState<RecordingsRead | null>(null);
  const [kept, setKept] = useState(false);

  const disconnect = useMutation({
    mutationFn: () => runOperation(press, {}),
    onSuccess: () => {
      setAsked(null);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  if (asked !== null && asked !== recordings) {
    setAsked(null);
  }

  if (!recordings.isConnected) {
    return disconnect.isSuccess ? (
      <p role="status">
        nixie no longer has the key. It still works at {recordings.listener}, so end it there too.
      </p>
    ) : null;
  }

  return (
    <>
      {asked === recordings ? (
        <div
          aria-label={`Disconnect ${recordings.listener}`}
          className={pageStyles.stack}
          role="group"
        >
          <span>
            Erase the key for {recordings.listener}? The assistant won’t be able to answer questions
            about recordings until you save another key. It still works at {recordings.listener}, so
            revoke it there too.
          </span>
          <ConfirmButtons
            confirmLabel="Disconnect it"
            cancelLabel="Keep"
            disabled={disconnect.isPending}
            pending={disconnect.isPending}
            onConfirm={() => {
              disconnect.mutate();
            }}
            onCancel={() => {
              setKept(true);
              setAsked(null);

              disconnect.reset();
            }}
          />
        </div>
      ) : (
        <div className={pageStyles.actions}>
          <Pressable
            label="Replace the key"
            size="medium"
            kind="plain"
            disabled={disconnect.isPending}
            autoFocus={props.cancelled && !kept}
            onClick={props.onReplace}
          />
          <Pressable
            label="Disconnect"
            kind="plain"
            size="medium"
            disabled={disconnect.isPending}
            autoFocus={kept}
            onClick={() => {
              setAsked(recordings);
            }}
          />
        </div>
      )}
      <PressWait press={press} />
      {disconnect.isError ? (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      ) : null}
    </>
  );
}
