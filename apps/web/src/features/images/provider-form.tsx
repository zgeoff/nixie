import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { SETTINGS_CHANGE_KEY } from './constants.ts';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

export interface ProviderFormProps {
  readonly provider: ImagesSettings['providers'][number];
}

// Takes a provider's key, which the page drops once nixie has it, and lets the provider go.
export function ProviderForm(props: ProviderFormProps): ReactNode {
  const provider = props.provider;
  const id = useId();
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');

  const connect = useSecretSave('images.connect', provider, {
    mutationKey: SETTINGS_CHANGE_KEY,
    onSaved: (saved) => {
      if (key.trim() === saved.key) {
        setKey('');
      }
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('images.read-settings') }),
  });

  const disconnect = useImagesChange('images.disconnect', provider);

  // pending while any change of the settings goes on, the save of a key too
  const isPending = disconnect.isPending;

  return (
    <form
      aria-label={provider.name}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ provider: provider.id, key: key.trim() });
      }}
    >
      <p>
        {provider.name}: {provider.isConnected ? 'connected' : 'not connected'}
      </p>
      <div className={pageStyles.form}>
        <label htmlFor={id}>{provider.isConnected ? 'New API key' : 'API key'}</label>
        <input
          autoComplete="off"
          id={id}
          onChange={(event) => {
            setKey(event.target.value);
          }}
          type="password"
          value={key}
        />
        <button
          className={pageStyles.button}
          disabled={isPending || key.trim() === ''}
          type="submit"
        >
          Save
        </button>
        {provider.isConnected ? (
          <button
            className={pageStyles.button}
            disabled={isPending}
            onClick={() => {
              disconnect.run({ provider: provider.id });
            }}
            type="button"
          >
            Disconnect
          </button>
        ) : null}
      </div>
      {disconnect.isDone && !provider.isConnected ? (
        <p role="status">
          nixie no longer has the key. It still works at {provider.name}, so end it there too.
        </p>
      ) : null}
      <PressWait press={connect.press} />
      <PressWait press={disconnect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
      {disconnect.error === null ? null : (
        <p role="alert">{describePressError('It did not disconnect.', disconnect.error)}</p>
      )}
    </form>
  );
}
