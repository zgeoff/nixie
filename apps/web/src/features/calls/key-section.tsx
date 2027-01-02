import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { CallsRead } from './types.ts';
import { useCallsChange } from './use-calls-change.ts';

export interface KeySectionProps {
  readonly read: CallsRead;
}

// The key of the speech service: the field for one, and the way to erase it.
export function KeySection(props: KeySectionProps): ReactNode {
  const read = props.read;
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<'replace' | 'disconnect' | null>(null);

  const connect = useSecretSave('calls.connect', read, {
    onSaved: () => {
      setDialog(null);
    },
    refresh: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('calls.read') }),
  });

  const disconnect = useCallsChange('calls.disconnect', read);
  const isChanging = connect.isPending || disconnect.change.isPending;
  const canSave = !isChanging && connect.secret.trim() !== '';

  const cancel = () => {
    connect.drop();
    disconnect.change.reset();

    setDialog(null);
  };

  const key = (
    <form
      aria-label={`Connect ${read.service}`}
      className={css({
        display: 'flex',
        alignItems: 'flex-end',
        flexWrap: 'wrap',
        gap: '3',
        '& > [data-field]': { flex: '1 1 15rem' },
      })}
      onSubmit={(event) => {
        event.preventDefault();

        if (canSave) {
          connect.mutate({ key: connect.secret });
        }
      }}
    >
      <TextField
        label="API key"
        placeholder={`Paste your ${read.company} key`}
        autoComplete="off"
        onChange={(event) => {
          connect.setSecret(event.target.value);
        }}
        type="password"
        value={connect.secret}
      />
      <Pressable
        kind="sky"
        size="medium"
        label={read.isConnected ? 'Replace the key' : 'Save the key'}
        disabled={!canSave}
        type="submit"
      />
      {read.isConnected ? (
        <Pressable
          kind="plain"
          size="medium"
          label="Cancel"
          type="button"
          disabled={isChanging}
          onClick={cancel}
        />
      ) : null}
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
    </form>
  );

  return (
    <section
      aria-label="Speech service"
      className={css({
        display: 'flex',
        flexDirection: 'column',
        gap: '3',
        minWidth: '0',
        '&[data-connected=true]': {
          borderTopWidth: '1px',
          borderColor: 'border.hairline',
          paddingTop: '4',
        },
      })}
      data-connected={read.isConnected}
    >
      <div className={pageStyles.actions}>
        <h2 className={pageStyles.subheading}>{read.service}</h2>
        {read.isConnected ? <span className={pageStyles.muted}>Connected</span> : null}
      </div>
      {read.isConnected ? (
        <div className={pageStyles.actions}>
          <Pressable
            kind="plain"
            size="small"
            label="Replace API key"
            disabled={isChanging}
            onClick={() => {
              setDialog('replace');
            }}
          />
          <Pressable
            kind="plain"
            size="small"
            label="Disconnect"
            disabled={isChanging}
            onClick={() => {
              setDialog('disconnect');
            }}
          />
        </div>
      ) : (
        key
      )}
      {read.isConnected && dialog === 'replace' ? (
        <ConfirmationDialog
          heading={`Replace ${read.service} API key`}
          onDismiss={isChanging ? null : cancel}
        >
          {key}
        </ConfirmationDialog>
      ) : null}
      {read.isConnected && dialog === 'disconnect' ? (
        <ConfirmationDialog
          heading={`Disconnect ${read.service}?`}
          onDismiss={isChanging ? null : cancel}
        >
          <p>This ends any call in progress.</p>
          <PressWait press={disconnect.press} />
          {disconnect.change.isError ? (
            <p role="alert">
              {describePressError('It did not disconnect.', disconnect.change.error)}
            </p>
          ) : null}
          <ConfirmButtons
            confirmLabel="Disconnect it"
            cancelLabel="Keep"
            disabled={isChanging}
            pending={disconnect.change.isPending}
            onCancel={cancel}
            onConfirm={() => {
              disconnect.change.mutate({}, { onSuccess: cancel });
            }}
          />
        </ConfirmationDialog>
      ) : null}
    </section>
  );
}
