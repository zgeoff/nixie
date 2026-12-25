import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NotificationsRead } from './types.ts';

export interface QuietHoursFormProps {
  readonly quietHours: NotificationsRead['settings']['quietHours'];
}

// The hours in which only what can't wait alerts. Rendered under a key of what nixie holds, so a change from
// another device shows here.
export function QuietHoursForm(props: QuietHoursFormProps): ReactNode {
  const quietHours = props.quietHours;
  const press = usePress('notifications.change-settings', quietHours);
  const [from, setFrom] = useState(quietHours?.from ?? '');
  const [until, setUntil] = useState(quietHours?.until ?? '');

  const change = useMutation({
    mutationFn: (next: NotificationsRead['settings']['quietHours']) =>
      runOperation(press, { quietHours: next }),
  });

  return (
    <form
      aria-label="Quiet hours"
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();
        change.mutate({ from, until });
      }}
    >
      <h2 className={pageStyles.subheading}>Quiet hours</h2>
      <p className={pageStyles.muted}>Until they end, nixie alerts you only to what can't wait.</p>
      <div className={pageStyles.form}>
        <label>
          From{' '}
          <input
            onChange={(event) => {
              setFrom(event.target.value);
            }}
            required
            type="time"
            value={from}
          />
        </label>
        <label>
          Until{' '}
          <input
            onChange={(event) => {
              setUntil(event.target.value);
            }}
            required
            type="time"
            value={until}
          />
        </label>
      </div>
      <div className={pageStyles.actions}>
        <button className={pageStyles.button} disabled={change.isPending} type="submit">
          Save
        </button>
        {quietHours === null ? null : (
          <button
            className={pageStyles.button}
            disabled={change.isPending}
            onClick={() => {
              change.mutate(null);
            }}
            type="button"
          >
            Clear
          </button>
        )}
      </div>
      {change.isError ? (
        <p role="alert">{describePressError('Your quiet hours did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}
