import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../act/build-operation-query.ts';
import { PressWait } from '../act/press-wait.tsx';
import { runOperation } from '../act/run-operation.ts';
import { usePress } from '../act/use-press.ts';
import { describePressError } from '../errors/describe-press-error.ts';
import { describeRequestError } from '../errors/describe-request-error.ts';
import { pageStyles } from '../shell/page-styles.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { useBrowserLock } from './use-browser-lock.ts';

// Locks this browser, and sets when it locks itself.
export function LockPage(): ReactNode {
  const nixie = useNixieClient();
  const lock = useQuery(buildOperationQuery(nixie, 'devices.read-lock', {}));

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Lock this browser</h1>
      <p>
        Press Lock now, at the top of every page. A locked browser shows nothing of nixie, in any of
        its tabs, until you open it with your passkey.
      </p>
      <h2 className={pageStyles.subheading}>Lock by itself</h2>
      {lock.isPending ? <p className={pageStyles.muted}>Loading…</p> : null}
      {lock.isError ? (
        <p role="alert">The setting did not load. {describeRequestError(lock.error)}</p>
      ) : null}
      {lock.isSuccess ? (
        <AutoLockForm afterMinutes={lock.data.afterMinutes} key={lock.data.lockNumber} />
      ) : null}
    </main>
  );
}

interface AutoLockFormProps {
  readonly afterMinutes: number | null;
}

function AutoLockForm(props: AutoLockFormProps): ReactNode {
  const lock = useBrowserLock();
  const queryClient = useQueryClient();
  const press = usePress('devices.set-auto-lock', props.afterMinutes);
  const [minutes, setMinutes] = useState(String(props.afterMinutes ?? 10));

  const save = useMutation({
    mutationFn: (afterMinutes: number | null) => runOperation(press, { afterMinutes }),
    onSuccess: async () => {
      lock.check();

      await queryClient.invalidateQueries({ queryKey: buildOperationKey('devices.read-lock') });
    },
  });

  return (
    <>
      <p>
        {props.afterMinutes === null
          ? 'It never locks by itself.'
          : `It locks once nobody has touched it for ${formatMinutes(props.afterMinutes)}.`}
      </p>
      <form
        aria-label="Lock by itself"
        className={pageStyles.form}
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate(Number(minutes));
        }}
      >
        <label>
          Minutes without a touch{' '}
          <input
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
        </label>
        <button className={pageStyles.button} disabled={save.isPending} type="submit">
          Save
        </button>
        {props.afterMinutes === null ? null : (
          <button
            className={pageStyles.button}
            disabled={save.isPending}
            onClick={() => {
              save.mutate(null);
            }}
            type="button"
          >
            Never lock by itself
          </button>
        )}
      </form>
      <PressWait press={press} />
      {save.isError ? (
        <p role="alert">{describePressError('Saving did not finish.', save.error)}</p>
      ) : null}
    </>
  );
}

function formatMinutes(minutes: number): string {
  return minutes === 1 ? '1 minute' : `${String(minutes)} minutes`;
}
