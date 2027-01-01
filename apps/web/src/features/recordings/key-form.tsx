import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { RecordingsRead } from './types.ts';

export interface KeyFormProps {
  readonly recordings: RecordingsRead;
}

// Takes a pasted key, and drops it from the page once nixie has it.
export function KeyForm(props: KeyFormProps): ReactNode {
  const recordings = props.recordings;
  const queryClient = useQueryClient();
  const [isSaved, setSaved] = useState(false);

  const connect = useSecretSave('recordings.connect', recordings, {
    onSaved: () => {
      setSaved(true);
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  return (
    <form
      aria-label={`The key for ${recordings.listener}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        setSaved(false);

        connect.mutate({ key: connect.secret });
      }}
    >
      <div className={pageStyles.form}>
        <TextField
          label="Key"
          autoComplete="off"
          onChange={(event) => {
            connect.setSecret(event.target.value);
          }}
          placeholder={recordings.isConnected ? 'Paste another key to replace it' : 'Paste a key'}
          type="password"
          value={connect.secret}
        />
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={connect.isPending || connect.secret.trim() === ''}
          label={connect.isPending ? 'Saving…' : 'Save'}
        />
      </div>
      {isSaved && recordings.isConnected ? (
        <p role="status">
          nixie has the key. It tries it with the first question about a recording.
        </p>
      ) : null}
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
    </form>
  );
}
