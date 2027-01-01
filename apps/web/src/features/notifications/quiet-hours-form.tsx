import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NotificationsRead } from './types.ts';

export interface QuietHoursFormProps {
  readonly quietHours: NotificationsRead['quietHours'];
}

// The hours in which only what can't wait alerts. Rendered under a key of what nixie holds, so a change from
// another device shows here.
export function QuietHoursForm(props: QuietHoursFormProps): ReactNode {
  const quietHours = props.quietHours;
  const press = usePress('notifications.change-settings', quietHours);
  const [from, setFrom] = useState(quietHours?.from ?? '');
  const [until, setUntil] = useState(quietHours?.until ?? '');

  const change = useMutation({
    mutationFn: (next: NotificationsRead['quietHours']) =>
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
      <h2
        className={css({ display: 'flex', alignItems: 'center', gap: '2', textStyle: 'listTitle' })}
      >
        <svg aria-hidden="true" width="26" height="26" viewBox="0 0 28 28">
          <path
            d="M21 21A12 12 0 0 1 8 4a12 12 0 1 0 15 17z"
            className={css({ fill: 'bright.yellow' })}
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
        </svg>
        Quiet hours
      </h2>
      <p className={pageStyles.muted}>Until they end, nixie alerts you only to what can't wait.</p>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,8rem),1fr))',
          gap: '3',
          maxWidth: '25rem',
        })}
      >
        <label className={pageStyles.field}>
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
        <label className={pageStyles.field}>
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
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={change.isPending}
          label="Save"
        />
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
