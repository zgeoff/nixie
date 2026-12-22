import { ignoreRejection } from '@zgeoff/std';
import { use, useState } from 'react';
import type { ReactNode } from 'react';
import { css } from '../styled-system/css';
import { ClientLockContext } from './client-lock-context';

const form = css({
  display: 'grid',
  gap: '2',
  marginBlock: '5',
  '& button, & input': {
    padding: '2',
    borderWidth: '1px',
    borderColor: 'borderStrong',
    borderRadius: 'md',
  },
  '& button': { cursor: 'pointer', justifySelf: 'start' },
  '& input': { width: '24' },
});

export function ClientLockSettings(): ReactNode {
  const lock = use(ClientLockContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (!lock?.state) {
    return null;
  }

  const idleMs = lock.state.idleMs;

  const writeInterval = async (interval: number | null) => {
    setBusy(true);
    setError(false);

    try {
      await lock.confirm(interval);
    } catch {
      setError(true);

      lock.check();
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      aria-label="Automatic lock"
      className={form}
      onSubmit={(event) => {
        event.preventDefault();

        const minutes = Number(new FormData(event.currentTarget).get('idle-minutes'));

        ignoreRejection(
          writeInterval(minutes * 60_000),
          'a failed write shows an alert in the form',
        );
      }}
    >
      <h2 className={css({ fontSize: 'lg', fontWeight: 'bold' })}>Lock this browser</h2>
      <p>
        {idleMs === null
          ? 'Automatic locking is off.'
          : `This browser locks after ${idleMs / 60_000} minutes without input.`}{' '}
        Use a passkey to reopen it. Calls keep playing when it locks automatically.
      </p>
      <p>With automatic locking on, notifications hide details even while the browser is open.</p>
      <label>
        Minutes without input{' '}
        <input
          key={idleMs ?? 'off'}
          type="number"
          name="idle-minutes"
          min={1}
          max={1440}
          defaultValue={(idleMs ?? 300_000) / 60_000}
          required
        />
      </label>
      <button type="submit" disabled={busy}>
        {idleMs === null ? 'Enable with a passkey' : 'Save interval'}
      </button>
      {idleMs !== null && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            ignoreRejection(writeInterval(null), 'a failed write shows an alert in the form');
          }}
        >
          Turn off automatic locking
        </button>
      )}
      {error && (
        <p role="alert">The passkey check did not finish. Your settings have not changed.</p>
      )}
    </form>
  );
}
