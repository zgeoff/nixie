import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { formatList } from './format-list.ts';

export interface PasskeyRowProps {
  readonly passkey: OutputOf<'devices.list-passkeys'>[number];

  // Whether this session has the page of locked secrets, where another passkey gets a copy of the key.
  readonly hasLocksPage: boolean;
}

// One passkey, which you can remove unless something locked still needs it.
export function PasskeyRow(props: PasskeyRowProps): ReactNode {
  const passkey = props.passkey;
  const name = passkey.label ?? 'Passkey with no name';
  const queryClient = useQueryClient();
  const press = usePress('devices.revoke-passkey', passkey.passkeyID);
  const [isOpen, setOpen] = useState(false);

  const remove = useMutation({
    mutationFn: () => runOperation(press, { passkeyID: passkey.passkeyID }),
    onSuccess: () => {
      setOpen(false);
    },
    onError: (error) => {
      // something was locked since the page read the list, which then says what needs it
      if (error instanceof ActionFailureError && error.result.kind === 'refused') {
        setOpen(false);
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list-passkeys') }),
  });

  const neededFor = passkey.neededFor;

  if (passkey.endedAtMs !== null) {
    return (
      <li aria-label={name} className={pageStyles.row}>
        <strong>{name}</strong>
        <span className={pageStyles.muted}>
          Removed <ShownTime atMs={passkey.endedAtMs} />
        </span>
      </li>
    );
  }

  return (
    <li aria-label={name} className={pageStyles.row}>
      <strong>{name}</strong>
      <span className={pageStyles.muted}>
        {passkey.isSynced ? 'Synced between your devices' : 'On one device'} · Added{' '}
        <ShownTime atMs={passkey.addedAtMs} />{' '}
        {passkey.allowedBy === 'host-code' ? 'with a code from the host' : 'with another passkey'} ·{' '}
        {passkey.lastUsedAtMs === null ? (
          'Never used'
        ) : (
          <>
            Last used <ShownTime atMs={passkey.lastUsedAtMs} />
          </>
        )}
      </span>
      {neededFor.length === 0 ? null : (
        <span>
          Only this passkey opens {formatList(neededFor)}, so you can’t remove it yet.
          {props.hasLocksPage ? ' Give another passkey a copy of the key on Locked secrets.' : null}
        </span>
      )}
      {neededFor.length === 0 && !isOpen ? (
        <div className={pageStyles.actions}>
          <button
            aria-label={`Remove ${name}`}
            className={pageStyles.button}
            onClick={() => {
              remove.reset();

              setOpen(true);
            }}
            type="button"
          >
            Remove
          </button>
        </div>
      ) : null}
      {neededFor.length === 0 && isOpen ? (
        <div aria-label={`Remove ${name}`} className={pageStyles.confirmation} role="group">
          <span>
            Remove “{name}”? nixie then never takes it again.
            {passkey.isSynced
              ? ' It stays in your password manager, so delete it there too.'
              : null}
          </span>
          <button
            disabled={remove.isPending}
            onClick={() => {
              remove.mutate();
            }}
            type="button"
          >
            Remove the passkey
          </button>
          <button
            disabled={remove.isPending}
            onClick={() => {
              setOpen(false);

              remove.reset();
            }}
            type="button"
          >
            Keep it
          </button>
        </div>
      ) : null}
      <PressWait press={press} />
      {remove.isError ? (
        <p role="alert">{describePressError('The passkey was not removed.', remove.error)}</p>
      ) : null}
    </li>
  );
}
