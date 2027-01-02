import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useBrowserLock } from '../../system/lock/use-browser-lock.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

interface AutoLockProps {
  readonly isOnPasskeysPage?: boolean;
}

// Keep the control available after the last passkey goes, so a delay can still be cleared.
export function AutoLock(props: AutoLockProps): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildOperationQuery(nixie, 'devices.read-lock', {}));
  const passkeys = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));
  const hasPasskey = passkeys.data?.some((passkey) => passkey.endedAtMs === null) === true;
  const isSet = lock.data !== undefined && lock.data.afterMinutes !== null;

  if (!hasPasskey && !isSet && !lock.isError) {
    if (passkeys.isPending || lock.isPending) {
      return (
        <p className={pageStyles.muted} role="status">
          Checking auto-lock…
        </p>
      );
    }

    if (passkeys.isError) {
      return (
        <div className={pageStyles.actions}>
          <p role="alert">Couldn’t check passkeys. {describeRequestError(passkeys.error)}</p>
          <Pressable
            label="Retry"
            kind="plain"
            size="small"
            onClick={() => {
              void passkeys.refetch();
            }}
          />
        </div>
      );
    }

    return (
      <div className={pageStyles.rowHeader}>
        <div>
          <h2 className={pageStyles.subheading}>Auto-lock</h2>
          <p className={pageStyles.muted}>Add a passkey to turn on auto-lock.</p>
        </div>
        {props.isOnPasskeysPage === true ? null : (
          <Link className={pageStyles.sectionLink} to="/passkeys">
            Passkeys
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className={pageStyles.stack}>
      <h2 className={pageStyles.subheading}>Auto-lock this browser</h2>
      {lock.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {lock.isError ? (
        <p role="alert">
          The setting did not load. {describeRequestError(lock.error)}{' '}
          <Pressable
            kind="plain"
            size="medium"
            label="Load the setting again"
            disabled={lock.isFetching}
            onClick={() => {
              void lock.refetch();
            }}
          />
        </p>
      ) : null}
      {lock.isSuccess ? (
        <p role="status">
          {lock.data.afterMinutes === null
            ? 'It never locks by itself.'
            : `It locks once nobody has touched it for ${formatMinutes(lock.data.afterMinutes)}.`}
        </p>
      ) : null}
      {isSet && passkeys.isSuccess && !hasPasskey ? (
        <p role="alert">
          Add a passkey before this browser locks. Otherwise you’ll need to sign out and enrol it
          again.
        </p>
      ) : null}
      {lock.data === undefined ? null : (
        <AutoLockForm afterMinutes={lock.data.afterMinutes} key={lock.data.lockNumber} />
      )}
      <p className={css({ maxWidth: '70ch', textStyle: 'note', color: 'text.muted' })}>
        Auto-lock covers all nixie tabs in this browser. Calls keep playing.
      </p>
    </div>
  );
}

function formatMinutes(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${String(minutes)} minutes`;
}

interface AutoLockFormProps {
  readonly afterMinutes: number | null;
}

function AutoLockForm(props: AutoLockFormProps): ReactNode {
  const lock = useBrowserLock();
  const queryClient = useQueryClient();
  const press = usePress('devices.set-auto-lock', props.afterMinutes);
  const [minutes, setMinutes] = useState(String(props.afterMinutes ?? 5));
  const duration = Number(minutes);

  const canSave =
    Number.isInteger(duration) &&
    duration >= 1 &&
    duration <= 1440 &&
    duration !== props.afterMinutes;

  const save = useMutation({
    mutationFn: (afterMinutes: number | null) => runOperation(press, { afterMinutes }),
    onSuccess: async () => {
      lock.check();

      await queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.read-lock') });
    },
  });

  return (
    <>
      <form
        aria-label="Auto-lock this browser"
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();

          if (canSave && !save.isPending) {
            save.mutate(duration);
          }
        }}
      >
        <TextField
          label="Minutes of inactivity"
          disabled={save.isPending}
          hint="Choose a whole number from 1 to 1,440."
          max={1440}
          min={1}
          onChange={(event) => {
            setMinutes(event.target.value);
          }}
          required
          step={1}
          type="number"
          value={minutes}
        />
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={!canSave || save.isPending}
          label="Save"
        />
        {props.afterMinutes === null ? null : (
          <Pressable
            kind="plain"
            size="medium"
            label="Never lock by itself"
            disabled={save.isPending}
            onClick={() => {
              save.mutate(null);
            }}
          />
        )}
      </form>
      <PressWait press={press} />
      {save.isError ? (
        <p role="alert">{describePressError('Saving did not finish.', save.error)}</p>
      ) : null}
    </>
  );
}
