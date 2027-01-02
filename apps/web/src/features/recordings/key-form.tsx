import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { DisconnectControl } from './disconnect-control.tsx';
import type { RecordingsRead } from './types.ts';

export interface KeyFormProps {
  readonly recordings: RecordingsRead;
}

// Takes a pasted key, and drops it from the page once nixie has it.
export function KeyForm(props: KeyFormProps): ReactNode {
  const recordings = props.recordings;
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<'idle' | 'edit' | 'cancelled' | 'saved'>('idle');

  const connect = useSecretSave('recordings.connect', recordings, {
    onSaved: () => {
      setMode('saved');
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
  });

  const cancel = () => {
    connect.drop();

    setMode('cancelled');
  };

  const canSave = !connect.isPending && connect.secret.trim() !== '';

  return (
    <>
      {mode === 'edit' || !recordings.isConnected ? (
        <form
          aria-label={`The key for ${recordings.listener}`}
          className={css({
            display: 'flex',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: '3',
            '& > [data-field]': { flex: '1 1 15rem' },
          })}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !connect.isPending) {
              event.stopPropagation();

              cancel();
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();

            if (canSave) {
              connect.mutate({ key: connect.secret });
            }
          }}
        >
          <TextField
            label="Key"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={recordings.isConnected}
            onChange={(event) => {
              setMode('edit');

              connect.setSecret(event.target.value);
            }}
            placeholder="Paste the listening API key"
            type="password"
            value={connect.secret}
          />
          <div className={pageStyles.actions}>
            <Pressable
              kind="sky"
              size="medium"
              type="submit"
              disabled={!canSave}
              label={connect.isPending ? 'Saving…' : 'Save the key'}
            />
            {recordings.isConnected ? (
              <Pressable
                kind="plain"
                size="medium"
                label="Cancel"
                disabled={connect.isPending}
                onClick={cancel}
              />
            ) : null}
          </div>
        </form>
      ) : null}
      {mode === 'saved' && recordings.isConnected ? (
        <p role="status">
          nixie has the key. It tries it with the first question about a recording.
        </p>
      ) : null}
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
      {mode === 'edit' ? null : (
        <DisconnectControl
          recordings={recordings}
          cancelled={mode === 'cancelled'}
          onReplace={() => {
            setMode('edit');
          }}
        />
      )}
    </>
  );
}
