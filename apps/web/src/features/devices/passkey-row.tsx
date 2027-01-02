import type { OutputOf } from '@heynixie/contract';
import { ConfirmDialog, Notice, Pressable, Row } from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { pickField } from '../../system/utils/pick-field.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatList } from './format-list.ts';
import { TapStatus } from './tap-status.tsx';

export interface PasskeyRowProps {
  readonly isLast: boolean;
  readonly passkey: OutputOf<'devices.list-passkeys'>[number];
}

// One passkey, which you can remove unless something locked still needs it.
export function PasskeyRow(props: PasskeyRowProps): ReactNode {
  const passkey = props.passkey;
  const name = passkey.label ?? 'Passkey with no name';
  const neededFor = passkey.neededFor;
  const endedAtMs = passkey.endedAtMs;
  const isNeeded = endedAtMs === null && neededFor.length > 0;

  return (
    <Row
      aria-label={name}
      end={endedAtMs === null && !isNeeded ? <RemovePasskey {...props} name={name} /> : null}
      facts={
        <>
          <p>
            {passkey.isSynced ? 'Synced' : 'On one device'} ·{' '}
            {passkey.lastUsedAtMs === null ? (
              'Never used'
            ) : (
              <>
                Last used <ShownTime atMs={passkey.lastUsedAtMs} />
              </>
            )}
          </p>
          <p>
            Added <ShownTime atMs={passkey.addedAtMs} />{' '}
            {passkey.allowedBy === 'host-code'
              ? 'with a code from the host'
              : 'with another passkey'}
          </p>
          {endedAtMs === null ? null : (
            <p>
              Removed <ShownTime atMs={endedAtMs} />
            </p>
          )}
        </>
      }
      lead={endedAtMs === null ? <KeyPicture /> : null}
      title={name}
    >
      {isNeeded ? (
        <Notice tone="plain">
          <p>Only this passkey opens {formatList(neededFor)}, so you can’t remove it yet.</p>
          <p>Give another passkey a copy of the key first.</p>
        </Notice>
      ) : null}
    </Row>
  );
}

interface RemovePasskeyProps extends PasskeyRowProps {
  readonly name: string;
}

function RemovePasskey(props: RemovePasskeyProps): ReactNode {
  const name = props.name;
  const [confirming, setConfirming] = useState(false);

  return (
    <>
      <Pressable
        aria-haspopup="dialog"
        aria-label={`Remove ${name}`}
        kind="plain"
        label="Remove"
        onClick={() => {
          setConfirming(true);
        }}
        size="small"
      />
      {confirming ? (
        <RemoveConfirmation
          {...props}
          onClose={() => {
            setConfirming(false);
          }}
        />
      ) : null}
    </>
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

  return (
    <ConfirmDialog
      cancelLabel="Keep it"
      confirmLabel="Remove the passkey"
      heading={`Remove ${name}?`}
      isDisabled={remove.isPending}
      isPending={remove.isPending && press.openSheet === null}
      onCancel={props.onClose}
      onConfirm={() => {
        remove.mutate();
      }}
      status={
        <TapStatus error={remove.error} press={press}>
          The passkey was not removed.
        </TapStatus>
      }
    >
      {props.isLast ? (
        <p>
          This is your last passkey. If a browser locks before you add another, you’ll need to sign
          out and enrol it again.
        </p>
      ) : null}
      {passkey.isSynced ? <p>The passkey stays in your password manager.</p> : null}
    </ConfirmDialog>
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

function KeyPicture(): ReactNode {
  return (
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
  );
}
