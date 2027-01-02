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
import { ConfirmButtons } from '../../system/design/confirm-buttons/confirm-buttons.tsx';
import { ConfirmationDialog } from '../../system/design/confirmation-dialog/confirmation-dialog.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatList } from './format-list.ts';

const passkeyRow = css({
  display: 'grid',
  gap: '2',
  borderColor: 'border.hairline',
  borderBottomWidth: '1px',
  paddingBlock: '4',
  gridTemplateColumns: 'minmax(0,1fr) auto',
  '& > span': { gridColumn: '1 / -1' },
});

export interface PasskeyRowProps {
  readonly isLast: boolean;
  readonly passkey: OutputOf<'devices.list-passkeys'>[number];
}

// One passkey, which you can remove unless something locked still needs it.
export function PasskeyRow(props: PasskeyRowProps): ReactNode {
  const passkey = props.passkey;
  const name = passkey.label ?? 'Passkey with no name';
  const neededFor = passkey.neededFor;

  const details = (
    <span className={css({ display: 'grid', gap: '1', textStyle: 'note', color: 'text.muted' })}>
      <span>
        {passkey.isSynced ? 'Synced' : 'On one device'} ·{' '}
        {passkey.lastUsedAtMs === null ? (
          'Never used'
        ) : (
          <>
            Last used <ShownTime atMs={passkey.lastUsedAtMs} />
          </>
        )}
      </span>
      <span>
        Added <ShownTime atMs={passkey.addedAtMs} />{' '}
        {passkey.allowedBy === 'host-code' ? 'with a code from the host' : 'with another passkey'}
      </span>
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

  return (
    <li aria-label={name} className={passkeyRow}>
      <strong
        className={css({
          textStyle: 'panelTitle',
          display: 'flex',
          gap: '3',
          alignItems: 'center',
        })}
      >
        <svg
          aria-hidden="true"
          width="36"
          height="30"
          viewBox="0 0 36 30"
          className={css({ flexShrink: 0, transform: 'rotate(-12deg)' })}
        >
          <path
            d="M19 11a9 9 0 1 0 0 8h5v4h5v-4h5v-8Z"
            className={css({ fill: 'bright.yellow', stroke: 'border.block' })}
            strokeLinejoin="round"
            strokeWidth="2"
          />
          <circle cx="9" cy="15" r="3" className={css({ fill: 'text.onBright' })} />
        </svg>
        {name}
      </strong>
      {details}
      {neededFor.length === 0 ? (
        <RemovePasskey {...props} name={name} />
      ) : (
        <>
          <span>Only this passkey opens {formatList(neededFor)}, so you can’t remove it yet.</span>
          <span className={pageStyles.muted}>Give another passkey a copy of the key first.</span>
        </>
      )}
    </li>
  );
}

interface RemovePasskeyProps extends PasskeyRowProps {
  readonly name: string;
}

function RemovePasskey(props: RemovePasskeyProps): ReactNode {
  const name = props.name;
  const [confirming, setConfirming] = useState(false);

  return (
    <div
      className={css({
        gridColumn: '2',
        gridRow: '1',
        alignSelf: 'center',
      })}
    >
      <Pressable
        kind="plain"
        size="small"
        label="Remove"
        aria-haspopup="dialog"
        aria-label={`Remove ${name}`}
        onClick={() => {
          setConfirming(true);
        }}
      />
      {confirming ? (
        <RemoveConfirmation
          {...props}
          onClose={() => {
            setConfirming(false);
          }}
        />
      ) : null}
    </div>
  );
}

interface RemoveConfirmationProps extends RemovePasskeyProps {
  readonly onClose: () => void;
}

function RemoveConfirmation(props: RemoveConfirmationProps): ReactNode {
  const name = props.name;
  const passkey = props.passkey;
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const press = usePress('devices.revoke-passkey', passkey.passkeyID);

  const remove = useMutation({
    mutationFn: () => runOperation(press, { passkeyID: passkey.passkeyID }),
    onSuccess: (end) => {
      props.onClose();

      if (end.kind === 'ran') {
        queryClient.setQueryData(
          buildOperationQuery(nixie, 'devices.list-passkeys', {}).queryKey,
          (listed) =>
            listed?.map((one) =>
              one.passkeyID === passkey.passkeyID
                ? { ...one, endedAtMs: end.value.endedAtMs }
                : one,
            ),
        );
      }
    },
    onError: (error) => {
      const needs = pickNeeds(error);

      if (needs !== null) {
        props.onClose();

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

  const pending = remove.isPending && press.openSheet === null;

  return (
    <ConfirmationDialog heading={`Remove ${name}?`} onDismiss={pending ? null : props.onClose}>
      {props.isLast ? (
        <p>
          This is your last passkey. If a browser locks before you add another, you’ll need to sign
          out and enrol it again.
        </p>
      ) : null}
      {passkey.isSynced ? (
        <p className={pageStyles.muted}>The passkey stays in your password manager.</p>
      ) : null}
      <ConfirmButtons
        key={press.openSheet === null ? 'confirm' : 'extra-press'}
        disabled={pending}
        pending={pending}
        confirmLabel={press.openSheet === null ? 'Remove the passkey' : 'Use your passkey'}
        cancelLabel="Keep it"
        onConfirm={
          press.openSheet ??
          (() => {
            remove.mutate();
          })
        }
        onCancel={props.onClose}
      />
      {press.openSheet === null ? <PressWait press={press} /> : null}
      {remove.isError ? (
        <p role="alert">{describePressError('The passkey was not removed.', remove.error)}</p>
      ) : null}
    </ConfirmationDialog>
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
