import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { TextField } from '../../system/design/text-field/text-field.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { useBrowserLock } from '../../system/lock/use-browser-lock.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';

// Sets when this browser locks itself. Only a passkey opens a lock, so it shows once you have one, and
// for as long as a time is set, because removing your last passkey turns nothing off.
export function AutoLock(): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildOperationQuery(nixie, 'devices.read-lock', {}));
  const passkeys = useQuery(buildOperationQuery(nixie, 'devices.list-passkeys', {}));
  const hasPasskey = passkeys.data?.some((passkey) => passkey.endedAtMs === null) === true;
  const isSet = lock.data !== undefined && lock.data.afterMinutes !== null;

  if (!hasPasskey && !isSet && !lock.isError) {
    return null;
  }

  return (
    <>
      <Ground />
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
        Use a passkey to unlock all nixie tabs in this browser. Calls keep playing when it locks
        automatically. You can still read notices on the lock screen unless your device hides them.
      </p>
    </>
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
