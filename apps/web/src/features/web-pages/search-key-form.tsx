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
import type { Connection } from './types.ts';
import { useConnectionChange } from './use-connection-change.ts';

export interface SearchKeyFormProps {
  readonly connection: Connection;
}

// Takes a pasted key. The page drops it once nixie has it, and shows only its fingerprint.
export function SearchKeyForm(props: SearchKeyFormProps): ReactNode {
  const connection = props.connection;
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<'idle' | 'edit' | Connection | 'cancelled'>('idle');

  const remove = useConnectionChange(connection, () => {
    setOpen('idle');
  });

  const connect = useSecretSave('web.connect', connection, {
    onSaved: () => {
      setOpen('idle');
    },
    refresh: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('web.connection') }),
  });

  const isRemoving = typeof open === 'object';

  if (isRemoving && open !== connection) {
    setOpen('idle');
  }

  const isChanging = connect.isPending || remove.isPending;
  const canSave = !isChanging && connect.secret.trim() !== '';

  const cancel = () => {
    connect.drop();

    setOpen('cancelled');
  };

  const keepKey = () => {
    setOpen('idle');

    remove.reset();
  };

  const showForm = !connection.isConnected || open === 'edit' || connection.fingerprint === null;

  return (
    <>
      {showForm ? (
        <form
          aria-label={`Key for ${connection.provider}`}
          className={css({
            display: 'flex',
            alignItems: 'flex-end',
            flexWrap: 'wrap',
            gap: '3',
            '& > [data-field]': { flex: '1 1 15rem' },
          })}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !isChanging) {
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
            placeholder={`${connection.provider} API key`}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            autoFocus={open === 'edit'}
            id="web-search-key"
            onChange={(event) => {
              setOpen('edit');

              connect.setSecret(event.target.value);
            }}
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
            {open === 'edit' && connection.isConnected ? (
              <Pressable
                kind="plain"
                size="medium"
                label="Cancel"
                disabled={isChanging}
                onClick={cancel}
              />
            ) : null}
          </div>
        </form>
      ) : null}
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError('The key was not saved.', connect.error)}</p>
      )}
      {connection.isConnected && isRemoving ? (
        <ConfirmationDialog heading="Remove the key?" onDismiss={isChanging ? null : keepKey}>
          <p>Web search will be unavailable until you save another {connection.provider} key.</p>
          <ConfirmButtons
            disabled={isChanging}
            pending={remove.isPending}
            confirmLabel="Remove it"
            cancelLabel="Keep"
            onConfirm={() => {
              remove.mutate({});
            }}
            onCancel={keepKey}
          />
          <PressWait press={remove.press} />
          {remove.error === null ? null : (
            <p role="alert">{describePressError('The key was not removed.', remove.error)}</p>
          )}
        </ConfirmationDialog>
      ) : null}
      {connection.isConnected && open !== 'edit' ? (
        <div className={pageStyles.actions}>
          {showForm ? null : (
            <Pressable
              kind="plain"
              size="medium"
              label="Replace the key"
              autoFocus={open === 'cancelled'}
              disabled={isChanging}
              onClick={() => {
                setOpen('edit');
              }}
            />
          )}
          <Pressable
            kind="plain"
            size="medium"
            label="Remove the key"
            aria-haspopup="dialog"
            disabled={isChanging}
            onClick={() => {
              setOpen(connection);
            }}
          />
        </div>
      ) : null}
    </>
  );
}
