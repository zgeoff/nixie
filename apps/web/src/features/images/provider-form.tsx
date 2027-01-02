import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { PictureBlock } from '../../system/design/picture-block/picture-block.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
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

  const connect = useSecretSave('images.connect', provider, {
    mutationKey: SETTINGS_CHANGE_KEY,
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('images.read-settings') }),
  });

  const disconnect = useImagesChange('images.disconnect', provider);

  // pending while any change of the settings goes on, the save of a key too
  const isPending = disconnect.isPending;

  return (
    <form
      aria-label={provider.name}
      className={pageStyles.row}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate({ provider: provider.id, key: connect.secret.trim() });
      }}
    >
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: {
            base: 'minmax(0, 1fr)',
            md: 'minmax(12rem, 1fr) minmax(0, 2.2fr)',
          },
          gap: '3',
          alignItems: 'center',
        })}
      >
        <div className={pageStyles.actions}>
          <ProviderPlug connected={provider.isConnected} />
          <p className={css({ textStyle: 'panelTitle', flex: '1', minWidth: '0' })}>
            {provider.name}: {provider.isConnected ? 'connected' : 'not connected'}
          </p>
        </div>
        <div
          className={css({
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'end',
            gap: '2',
            '& > [data-field]': { flex: '1 1 12rem' },
          })}
        >
          <TextField
            label={provider.isConnected ? 'New API key' : 'API key'}
            placeholder={`Paste your ${provider.name} key`}
            autoComplete="off"
            id={id}
            onChange={(event) => {
              connect.setSecret(event.target.value);
            }}
            type="password"
            value={connect.secret}
          />
          <Pressable
            kind={connect.secret.trim() === '' ? 'plain' : 'sky'}
            size="medium"
            label="Save"
            disabled={isPending || connect.secret.trim() === ''}
            type="submit"
          />
          {provider.isConnected ? (
            <Pressable
              kind="plain"
              size="medium"
              label="Disconnect"
              disabled={isPending}
              onClick={() => {
                disconnect.run({ provider: provider.id });
              }}
            />
          ) : null}
        </div>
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

interface ProviderPlugProps {
  readonly connected: boolean;
}

function ProviderPlug(props: ProviderPlugProps): ReactNode {
  const plug = props.connected ? 13 : 6;

  return (
    <svg aria-hidden="true" width="48" height="36" viewBox="0 0 48 36">
      <PictureBlock tone="bare" x={0} y={16} width={plug} height={4} radius={2} />
      <PictureBlock tone="bare" x={plug + 10} y={12} width={10} height={3} radius={1.5} />
      <PictureBlock tone="bare" x={plug + 10} y={21} width={10} height={3} radius={1.5} />
      <PictureBlock
        tone={props.connected ? 'sky' : 'raised'}
        border={2}
        x={plug - 2}
        y={7}
        width={16}
        height={22}
        radius={6}
      />
      <PictureBlock tone="bare" x={37} y={16} width={11} height={4} radius={2} />
      <PictureBlock
        tone={props.connected ? 'sky' : 'raised'}
        border={2}
        x={28}
        y={5}
        width={12}
        height={26}
        radius={5}
      />
    </svg>
  );
}
