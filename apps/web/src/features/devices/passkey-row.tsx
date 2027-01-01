import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatList } from './format-list.ts';

const passkeyRow = css({
  display: 'grid',
  gap: '2',
  borderBottomWidth: '1px',
  paddingBlock: '4',
  gridTemplateColumns: { base: 'minmax(0,1fr)', md: 'minmax(0,1fr) auto' },
  '& > :is(strong,span)': { gridColumn: '1' },
  '& > [role]': { gridColumn: '1 / -1' },
});

export interface PasskeyRowProps {
  readonly passkey: OutputOf<'devices.list-passkeys'>[number];
}

// One passkey, which you can remove unless something locked still needs it.
export function PasskeyRow(props: PasskeyRowProps): ReactNode {
  const passkey = props.passkey;
  const name = passkey.label ?? 'Passkey with no name';
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const press = usePress('devices.revoke-passkey', passkey.passkeyID);
  const [isOpen, setOpen] = useState(false);

  const remove = useMutation({
    mutationFn: () => runOperation(press, { passkeyID: passkey.passkeyID }),
    onSuccess: () => {
      setOpen(false);
    },
    onError: (error) => {
      const needs = pickNeeds(error);

      if (needs !== null) {
        setOpen(false);

        queryClient.setQueryData(
          buildOperationQuery(nixie, 'devices.list-passkeys', {}).queryKey,
          (listed) =>
            listed?.map((one) =>
              one.passkeyID === passkey.passkeyID ? { ...one, neededFor: needs } : one,
            ),
        );
      }
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.list-passkeys') }),
  });

  const neededFor = passkey.neededFor;

  const details = (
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
  );

  if (passkey.endedAtMs !== null) {
    return (
      <li aria-label={name} className={passkeyRow}>
        <strong className={css({ textStyle: 'panelTitle' })}>{name}</strong>
        {details}
        <span className={pageStyles.muted}>
          Removed <ShownTime atMs={passkey.endedAtMs} />
        </span>
      </li>
    );
  }

  const canRemove = neededFor.length === 0;

  return (
    <li aria-label={name} className={passkeyRow}>
      <strong className={css({ textStyle: 'panelTitle' })}>{name}</strong>
      {details}
      {neededFor.length === 0 ? null : (
        <span>Only this passkey opens {formatList(neededFor)}, so you can’t remove it yet.</span>
      )}
      {canRemove && !isOpen ? (
        <div
          className={css({
            gridColumn: { md: '2' },
            gridRow: { md: '1 / 3' },
            alignSelf: 'center',
          })}
        >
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
      {canRemove && isOpen ? (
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

// What needs the passkey, when nixie refuses because something was locked since the page read the
// list. Null for any other failure.
function pickNeeds(error: Error): string[] | null {
  if (!(error instanceof ActionFailureError) || error.result.kind !== 'refused') {
    return null;
  }

  const needs = pickField(error.result.refusal, 'neededFor');

  return Array.isArray(needs) ? needs.filter((need) => typeof need === 'string') : null;
}
