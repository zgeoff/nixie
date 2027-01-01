import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { css } from '../../styled-system/css';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { Ground } from '../../system/design/ground/ground.tsx';
import { Pressable } from '../../system/design/pressable/pressable.tsx';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import type { NotificationsRead } from './types.ts';

export interface QuietHoursFormProps {
  readonly quietHours: NotificationsRead['quietHours'];
  readonly onSaved: (hours: NotificationsRead['quietHours']) => void;
}

// The hours in which only what can't wait alerts. Rendered under a key of what nixie holds, so a change from
// another device shows here.
export function QuietHoursForm(props: QuietHoursFormProps): ReactNode {
  const explanation = useId();
  const invalid = useId();
  const quietHours = props.quietHours;
  const press = usePress('notifications.change-settings', quietHours);
  const [from, setFrom] = useState(quietHours?.from ?? '');
  const [until, setUntil] = useState(quietHours?.until ?? '');
  const sameTime = from !== '' && from === until;
  const isEdited = from !== (quietHours?.from ?? '') || until !== (quietHours?.until ?? '');

  const change = useMutation({
    mutationFn: (next: NotificationsRead['quietHours']) =>
      runOperation(press, { quietHours: next }),
    onSuccess: (result, next) => {
      if (result.kind === 'ran') {
        props.onSaved(next);
      }
    },
  });

  return (
    <form
      aria-label="Quiet hours"
      aria-describedby={explanation}
      className={pageStyles.stack}
      onSubmit={(event) => {
        event.preventDefault();

        if (!sameTime && !change.isPending) {
          change.mutate({ from, until });
        }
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
      <p id={explanation}>
        Choose quiet hours for all devices in nixie’s time zone. Urgent messages, urgent approvals
        and calls can still reach you. Other notices wait until quiet hours end.
      </p>
      <div>
        <p
          role="status"
          className={css({ textStyle: 'menuPlace', fontVariantNumeric: 'tabular-nums' })}
        >
          {quietHours === null
            ? 'Quiet hours are off.'
            : `Every day from ${formatRange(quietHours)}.`}
        </p>
        {isEdited && !sameTime && !change.isPending ? (
          <p className={pageStyles.muted} role="status">
            <strong>Unsaved changes</strong>
            {from && until ? ` from ${formatRange({ from, until })}.` : null}
          </p>
        ) : null}
        <Day from={from} until={until} />
      </div>
      <div
        className={css({
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,9rem),1fr))',
          gap: '3',
          '& label': { textStyle: 'menuPlace' },
        })}
      >
        <label className={pageStyles.field}>
          From{' '}
          <input
            onChange={(event) => {
              setFrom(event.target.value);
            }}
            disabled={change.isPending}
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
            disabled={change.isPending}
            required
            type="time"
            aria-invalid={sameTime}
            aria-describedby={sameTime ? invalid : undefined}
            value={until}
          />
        </label>
      </div>
      {sameTime ? (
        <p role="alert" id={invalid}>
          Choose a different end time.
        </p>
      ) : null}
      <div className={pageStyles.actions}>
        <Pressable
          kind="sky"
          size="medium"
          type="submit"
          disabled={change.isPending || sameTime}
          label="Save"
        />
        {quietHours === null ? null : (
          <Pressable
            kind="plain"
            size="medium"
            label="Clear"
            disabled={change.isPending}
            onClick={() => {
              change.mutate(null);
            }}
          />
        )}
        {change.isPending ? <p role="status">Saving…</p> : null}
      </div>
      {change.isError ? (
        <p role="alert">{describePressError('Your quiet hours did not change.', change.error)}</p>
      ) : null}
    </form>
  );
}

type DayProps = NonNullable<NotificationsRead['quietHours']>;

function formatRange(hours: DayProps): string {
  return `${hours.from} to ${hours.until}${hours.until < hours.from ? ' the next day' : ''}`;
}

function Day(props: DayProps): ReactNode {
  const blocks = useId();
  const start = toMinutes(props.from);
  const end = toMinutes(props.until);
  const firstEnd = end > start ? end : 1440;
  const hasRange = props.from !== '' && props.until !== '' && start !== end;

  return (
    <div aria-hidden="true" className={css({ marginBlockStart: '2' })}>
      <svg
        className={css({ display: 'block', width: 'full', height: '30px' })}
        viewBox="0 0 1440 60"
        preserveAspectRatio="none"
      >
        <defs>
          <pattern id={blocks} width="60" height="60" patternUnits="userSpaceOnUse">
            <rect x="4" width="52" height="70" rx="11" className={css({ fill: 'bright.yellow' })} />
          </pattern>
        </defs>
        {Array.from({ length: 24 }, (_, hour) => (
          <rect
            key={hour}
            x={hour * 60 + 4}
            y="32"
            width="52"
            height="40"
            rx="11"
            className={css({ fill: 'bg.slip' })}
          />
        ))}
        {hasRange ? (
          <g fill={`url(#${blocks})`}>
            {renderInterval(start, firstEnd)}
            {end < start && end > 0 ? renderInterval(0, end) : null}
          </g>
        ) : null}
      </svg>
      <Ground />
      <div
        className={css({
          display: 'flex',
          justifyContent: 'space-between',
          color: 'text.muted',
          textStyle: 'note',
          marginBlockStart: '1',
        })}
      >
        <span>Midnight</span>
        <span>Noon</span>
        <span>Midnight</span>
      </div>
    </div>
  );
}

function toMinutes(time: string): number {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
}

function renderInterval(start: number, end: number): ReactNode {
  const middle = (start + end) / 2;

  // A short interval can fit entirely in the gap between two hour blocks.
  if (end - start < 20) {
    return (
      <line
        x1={middle}
        x2={middle}
        y1="6"
        y2="60"
        vectorEffect="non-scaling-stroke"
        strokeWidth="4"
        strokeLinecap="round"
        className={css({ stroke: 'bright.yellow' })}
      />
    );
  }

  return <rect x={start} width={end - start} height="60" />;
}
