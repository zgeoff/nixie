import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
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

// Connects a server, or changes one that is connected. nixie never shows a key again, so a change
// starts with an empty one, which keeps the key as it is.
export function ServerForm(props: ServerFormProps): ReactNode {
  const server = props.server;
  const onClose = props.onClose;
  const press = usePress('mcp.connect', server);
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<ServerDraft>(() => buildDraft(server));

  const connect = useMutation({
    mutationFn: () => runOperation(press, buildConnectInput(draft, server !== null)),
    onSuccess: () => {
      setDraft(buildDraft(null));
      onClose?.();
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mcp.list-servers') }),
  });

  const failure = server === null ? 'The server was not connected.' : 'The server did not change.';

  const updateDraft = (changed: Partial<ServerDraft>) => {
    setDraft((before) => ({ ...before, ...changed }));
  };

  return (
    <form
      aria-label={server === null ? 'Connect a server' : `Change ${server.name}`}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        connect.mutate();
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
      <fieldset className={pageStyles.stack}>
        <legend>How nixie gets in</legend>
        <AccessChoice
          isChosen={draft.access === 'key'}
          label="With a key"
          onChoose={() => {
            updateDraft({ access: 'key' });
          }}
        />
        <AccessChoice
          isChosen={draft.access === 'sign-in'}
          label="By signing in"
          onChoose={() => {
            updateDraft({ access: 'sign-in' });
          }}
        />
      </fieldset>
      {draft.access === 'key' ? (
        <TextField
          isRequired={server?.access !== 'key'}
          isSecret
          label={server?.access === 'key' ? 'Key, or nothing to keep the one it has' : 'Key'}
          onChange={(key) => {
            updateDraft({ key });
          }}
          value={draft.key}
        />
      ) : (
        <>
          <ReturnAddress returnURL={props.returnURL} />
          <TextField
            isRequired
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
        </>
      )}
      <div className={pageStyles.actions}>
        <button className={pageStyles.button} disabled={connect.isPending} type="submit">
          {pickSaveLabel(server, connect.isPending)}
        </button>
        {onClose === null ? null : (
          <button
            className={pageStyles.button}
            disabled={connect.isPending}
            onClick={() => {
              setDraft(buildDraft(server));

              connect.reset();

              onClose();
            }}
            type="button"
          >
            Cancel
          </button>
        )}
      </div>
      <PressWait press={press} />
      {connect.isError ? <p role="alert">{describePressError(failure, connect.error)}</p> : null}
    </form>
  );
}

function buildDraft(server: ShownServer | null): ServerDraft {
  return {
    name: server?.name ?? '',
    url: server?.url ?? '',
    about: server?.about ?? '',
    within: server?.within ?? '',
    access: server === null || server.access === 'key' ? 'key' : 'sign-in',
    key: '',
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
    <label className={pageStyles.form}>
      {props.label}
      <input
        autoComplete="off"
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

interface AccessChoiceProps {
  readonly label: string;
  readonly isChosen: boolean;
  readonly onChoose: () => void;
}

function AccessChoice(props: AccessChoiceProps): ReactNode {
  return (
    <label className={pageStyles.check}>
      <input checked={props.isChosen} name="access" onChange={props.onChoose} type="radio" />
      {props.label}
    </label>
  );
}

function pickSaveLabel(server: ShownServer | null, isPending: boolean): string {
  if (isPending) {
    return server === null ? 'Connecting…' : 'Saving…';
  }

  return server === null ? 'Connect it' : 'Save the change';
}
