import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { PressWait } from '../../system/act/press-wait.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { ImagesSettings } from './types.ts';
import { useImagesChange } from './use-images-change.ts';

export interface ProviderFormProps {
  readonly provider: ImagesSettings['providers'][number];
}

// Takes a provider's key, which the page drops once nixie has it, and lets the provider go.
export function ProviderForm(props: ProviderFormProps): ReactNode {
  const provider = props.provider;
  const id = useId();
  const [key, setKey] = useState('');
  const connect = useImagesChange('images.connect', provider);
  const disconnect = useImagesChange('images.disconnect', provider);
  const isPending = connect.isPending || disconnect.isPending;

  return (
    <form
      aria-label={provider.name}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        connect.run(
          { provider: provider.id, key: key.trim() },
          {
            onSuccess: () => {
              setKey('');
            },
          },
        );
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
