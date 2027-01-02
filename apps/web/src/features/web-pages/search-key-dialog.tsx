import { FormDialog, TextField } from '@heynixie/design-system';
import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressError } from '../../system/act/press-error.tsx';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import type { Connection } from './types.ts';

interface SearchKeyDialogProps {
  readonly connection: Connection;
  readonly onClose: () => void;
}

// Takes a pasted key. The page drops it once nixie has it, and shows only its fingerprint.
export function SearchKeyDialog(props: SearchKeyDialogProps): ReactNode {
  const connection = props.connection;
  const queryClient = useQueryClient();

  const save = useSecretSave('web.connect', connection, {
    onSaved: props.onClose,
    refresh: () => queryClient.invalidateQueries({ queryKey: buildOperationKey('web.connection') }),
  });

  return (
    <FormDialog
      canSubmit={!save.isPending && save.secret.trim() !== ''}
      heading={connection.isConnected ? 'Replace the key' : 'Add a key'}
      isPending={save.isPending && save.press.openSheet === null}
      onClose={props.onClose}
      onSubmit={() => {
        save.mutate({ key: save.secret });
      }}
      status={
        <>
          <PressWait press={save.press} />
          <PressError error={save.error}>The key was not saved.</PressError>
        </>
      }
      submitLabel={save.isPending ? 'Saving…' : 'Save the key'}
    >
      <TextField
        autoCapitalize="none"
        autoComplete="off"
        label={`${connection.provider} API key`}
        onChange={(event) => {
          save.setSecret(event.target.value);
        }}
        spellCheck={false}
        type="password"
        value={save.secret}
      />
    </FormDialog>
  );
}
