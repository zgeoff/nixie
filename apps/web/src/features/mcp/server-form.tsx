import { useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { useSecretSave } from '../../system/act/use-secret-save.ts';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { SegmentedControl } from '../../system/design/segmented-control/segmented-control.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { buildConnectInput } from './build-connect-input.ts';
import type { ServerDraft } from './build-connect-input.ts';
import { hasConnectionChanged } from './has-connection-changed.ts';
import { ReturnAddress } from './return-address.tsx';
import type { ShownServer } from './types.ts';

export interface ServerFormProps {
  // The server to change, or null to connect a new one.
  readonly server: ShownServer | null;
  readonly returnURL: string | null;

  readonly onClose: () => void;
}

type TypedDraft = Omit<ServerDraft, 'key'>;

const fields = css({
  display: 'grid',
  gridTemplateColumns: { base: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' },
  gap: '4',
});

type Method = 'key' | 'oauth';

// Connects a server, or changes one that is connected, from what nixie holds of it.
export function ServerForm(props: ServerFormProps): ReactNode {
  const server = props.server;
  const onClose = props.onClose;
  const queryClient = useQueryClient();
  const [original] = useState(server);
  const [draft, setDraft] = useState<TypedDraft>(() => buildDraft(server));
  const hasChanged = hasConnectionChanged(original, server);
  const initialMethod = server?.access === 'key' ? 'key' : 'oauth';
  const [method, setMethod] = useState<Method>(initialMethod);

  const connect = useSecretSave('mcp.connect', server, {
    onSaved: () => {
      setDraft(buildDraft(null));
      onClose();
    },
    refresh: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('mcp.list-servers') }),
  });

  const failure = server === null ? 'The server was not connected.' : 'The server did not change.';

  const updateDraft = (changed: Partial<TypedDraft>) => {
    setDraft((before) => ({ ...before, ...changed }));
  };

  const cancel = () => {
    connect.drop();

    onClose();
  };

  return (
    <ConfirmationDialog
      size="form"
      heading={server === null ? 'Connect a server' : `Change ${server.name}`}
      onDismiss={connect.isPending ? null : cancel}
    >
      <form
        aria-label={server === null ? 'Connect a server' : `Change ${server.name}`}
        className={css({
          display: 'flex',
          flexDirection: 'column',
          gap: '4',
        })}
        onSubmit={(event) => {
          event.preventDefault();

          if (hasChanged || connect.isPending) {
            return;
          }

          const input =
            method === 'key'
              ? { ...draft, clientID: '', key: connect.secret }
              : { ...draft, key: '' };

          connect.mutate(buildConnectInput(input, server !== null));
        }}
      >
        <div className={fields}>
          {server === null ? (
            <TextField
              required
              label="Name"
              data-dialog-focus=""
              autoCapitalize="none"
              spellCheck={false}
              hint="Start with a letter. Use up to 32 lowercase letters and digits."
              autoComplete="off"
              onChange={(event) => {
                updateDraft({ name: event.target.value });
              }}
              placeholder="garden"
              value={draft.name}
            />
          ) : null}
          <TextField
            required
            label="Address"
            data-dialog-focus={server === null ? undefined : ''}
            hint="Use HTTPS unless the server is on a private network."
            inputMode="url"
            autoCapitalize="none"
            spellCheck={false}
            autoComplete="off"
            onChange={(event) => {
              updateDraft({ url: event.target.value });
            }}
            placeholder="https://garden.example.org/mcp"
            value={draft.url}
          />
          <TextField
            placeholder="Check the watering schedule"
            label="What it is for, if you like"
            autoComplete="off"
            onChange={(event) => {
              updateDraft({ about: event.target.value });
            }}
            value={draft.about}
          />
          <TextField
            label="Private network it is in, if any"
            autoComplete="off"
            onChange={(event) => {
              updateDraft({ within: event.target.value });
            }}
            placeholder="192.168.1.0/24"
            value={draft.within}
          />
        </div>
        <div className={pageStyles.rowHeader}>
          <h3 className={css({ textStyle: 'panelTitle' })}>Connection method</h3>
          <fieldset
            disabled={connect.isPending}
            className={css({ minWidth: '0', maxWidth: 'full' })}
          >
            <SegmentedControl<Method>
              label="Connection method"
              options={[
                { value: 'oauth', label: 'Sign in with OAuth' },
                { value: 'key', label: 'Use a key' },
              ]}
              value={method}
              onChange={(next) => {
                if (method !== next) {
                  connect.drop();

                  setMethod(next);
                }
              }}
            />
          </fieldset>
        </div>
        {method === 'key' ? (
          <>
            <TextField
              type="password"
              required
              hint={
                server?.access === 'key'
                  ? 'Paste the key again or enter a new one to save changes.'
                  : 'Paste the bearer key from the server.'
              }
              autoComplete="new-password"
              label="Key"
              onChange={(event) => {
                connect.setSecret(event.target.value);
              }}
              value={connect.secret}
            />
            {draft.url.trim().toLowerCase().startsWith('http:') ? (
              <p role="note">Anyone on this network could read the key you send over HTTP.</p>
            ) : null}
          </>
        ) : (
          <>
            <ReturnAddress returnURL={props.returnURL} />
            <div className={fields}>
              <TextField
                required
                autoCapitalize="none"
                spellCheck={false}
                placeholder="Client ID from the server"
                label="Client ID"
                autoComplete="off"
                onChange={(event) => {
                  updateDraft({ clientID: event.target.value });
                }}
                value={draft.clientID}
              />
              <TextField
                placeholder="read write"
                autoCapitalize="none"
                spellCheck={false}
                label="Scopes, with a space between them"
                autoComplete="off"
                onChange={(event) => {
                  updateDraft({ scopes: event.target.value });
                }}
                value={draft.scopes}
              />
            </div>
            {server?.access === 'signed-in' ? (
              <p className={pageStyles.muted}>
                Sign in again if you change the address, network or client ID, or remove a scope.
              </p>
            ) : null}
          </>
        )}
        {hasChanged && (
          <p role="alert">
            This connection changed while you were editing. Cancel and open Change again to use the
            latest settings.
          </p>
        )}
        <div className={pageStyles.actions}>
          <Pressable
            kind="sky"
            size="medium"
            type="submit"
            disabled={connect.isPending || hasChanged}
            label={pickSaveLabel(server, connect.isPending)}
          />
          <Pressable
            kind="plain"
            size="medium"
            label="Cancel"
            disabled={connect.isPending}
            onClick={cancel}
          />
        </div>
        <PressWait press={connect.press} />
        {connect.error === null ? null : (
          <p role="alert">{describePressError(failure, connect.error)}</p>
        )}
      </form>
    </ConfirmationDialog>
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

function pickSaveLabel(server: ShownServer | null, isPending: boolean): string {
  if (isPending) {
    return server === null ? 'Connecting…' : 'Saving…';
  }

  return server === null ? 'Connect it' : 'Save the change';
}
