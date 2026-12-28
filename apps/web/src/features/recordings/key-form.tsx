import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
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
  const [key, setKey] = useState('');
  const [sentKey, setSentKey] = useState('');
  const [isSaved, setSaved] = useState(false);

  const connect = useSecretSave('recordings.connect', recordings, {
    // react-query calls this from the latest render, so the key is what the field holds now. A key
    // typed during the save stays, because nixie does not have it.
    onSaved: () => {
      setSentKey('');

      if (key === sentKey) {
        setKey('');
        setSaved(true);
      }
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
        setSentKey(key);

        connect.mutate({ key });
      }}
    >
      <div className={pageStyles.form}>
        <input
          aria-label="Key"
          autoComplete="off"
          onChange={(event) => {
            setKey(event.target.value);
          }}
          placeholder={recordings.isConnected ? 'Paste another key to replace it' : 'Paste a key'}
          type="password"
          value={key}
        />
        <button
          className={pageStyles.button}
          disabled={connect.isPending || key.trim() === ''}
          type="submit"
        >
          {connect.isPending ? 'Saving…' : 'Save'}
        </button>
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
