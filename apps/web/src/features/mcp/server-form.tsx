import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildConnectInput } from './build-connect-input.ts';
import type { ServerDraft } from './build-connect-input.ts';
import { ReturnAddress } from './return-address.tsx';
import type { ShownServer } from './types.ts';

export interface ServerFormProps {
  // The server to change, or null to connect a new one.
  readonly server: ShownServer | null;
  readonly returnURL: string | null;

  // Null while no server is connected, because the form then stays.
  readonly onClose: (() => void) | null;
}

type TypedDraft = Omit<ServerDraft, 'key'>;

// Connects a server, or changes one that is connected, from what nixie holds of it.
export function ServerForm(props: ServerFormProps): ReactNode {
  const server = props.server;
  const onClose = props.onClose;
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<TypedDraft>(() => buildDraft(server));

  const connect = useSecretSave('mcp.connect', server, {
    onSaved: () => {
      setDraft(buildDraft(null));
      onClose?.();
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mcp.list-servers') }),
  });

  const failure = server === null ? 'The server was not connected.' : 'The server did not change.';

  const updateDraft = (changed: Partial<TypedDraft>) => {
    setDraft((before) => ({ ...before, ...changed }));
  };

  return (
    <form
      aria-label={server === null ? 'Connect a server' : `Change ${server.name}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate(buildConnectInput({ ...draft, key: connect.secret }, server !== null));
      }}
    >
      {server === null ? (
        <TextField
          isRequired
          label="Name"
          onChange={(name) => {
            updateDraft({ name });
          }}
          placeholder="garden"
          value={draft.name}
        />
      ) : null}
      <TextField
        isRequired
        label="Address"
        onChange={(url) => {
          updateDraft({ url });
        }}
        placeholder="https://garden.example/mcp"
        value={draft.url}
      />
      <TextField
        label="What it is for, if you like"
        onChange={(about) => {
          updateDraft({ about });
        }}
        value={draft.about}
      />
      <TextField
        label="Private network it is in, if any"
        onChange={(within) => {
          updateDraft({ within });
        }}
        placeholder="192.168.1.0/24"
        value={draft.within}
      />
      <TextField
        isSecret
        label="Key"
        onChange={(key) => {
          connect.setSecret(key);
        }}
        value={connect.secret}
      />
      {connect.secret.trim() === '' ? <ReturnAddress returnURL={props.returnURL} /> : null}
      <TextField
        isRequired={connect.secret.trim() === ''}
        label="Client ID"
        onChange={(clientID) => {
          updateDraft({ clientID });
        }}
        value={draft.clientID}
      />
      <TextField
        label="Scopes, with a space between them"
        onChange={(scopes) => {
          updateDraft({ scopes });
        }}
        value={draft.scopes}
      />
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={connect.isPending}
          label={pickSaveLabel(server, connect.isPending)}
        />
        {onClose === null ? null : (
          <button
            className={pageStyles.button}
            disabled={connect.isPending}
            onClick={() => {
              setDraft(buildDraft(server));

              connect.drop();

              onClose();
            }}
            type="button"
          >
            Cancel
          </button>
        )}
      </div>
      <PressWait press={connect.press} />
      {connect.error === null ? null : (
        <p role="alert">{describePressError(failure, connect.error)}</p>
      )}
    </form>
  );
}

function buildDraft(server: ShownServer | null): TypedDraft {
  return {
    name: server?.name ?? '',
    url: server?.url ?? '',
    about: server?.about ?? '',
    within: server?.within ?? '',
    clientID: server?.signIn?.clientID ?? '',
    scopes: server?.signIn?.scopes.join(' ') ?? '',
  };
}

interface TextFieldProps {
  readonly label: string;
  readonly value: string;
  readonly placeholder?: string;
  readonly isRequired?: boolean;
  readonly isSecret?: boolean;
  readonly onChange: (value: string) => void;
}

function TextField(props: TextFieldProps): ReactNode {
  return (
    <label className={pageStyles.setting}>
      {props.label}
      <input
        autoComplete={props.isSecret === true ? 'new-password' : 'off'}
        onChange={(event) => {
          props.onChange(event.target.value);
        }}
        placeholder={props.placeholder}
        required={props.isRequired === true}
        type={props.isSecret === true ? 'password' : 'text'}
        value={props.value}
      />
    </label>
  );
}

function pickSaveLabel(server: ShownServer | null, isPending: boolean): string {
  if (isPending) {
    return server === null ? 'Connecting…' : 'Saving…';
  }

  return server === null ? 'Connect it' : 'Save the change';
}
