import {
  FieldGrid,
  Ground,
  Inline,
  Loading,
  Pressable,
  Stack,
  TextField,
} from '@heynixie/design-system';
import { css } from '@heynixie/design-system/css';
import { useMutation } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useId, useState } from 'react';
import { PressError } from '../../system/act/press-error.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import type { NotificationsRead } from './types.ts';

export interface QuietHoursFormProps {
  readonly quietHours: NotificationsRead['quietHours'];
  readonly onSaved: (hours: NotificationsRead['quietHours']) => void;
}

// The hours in which only what can't wait alerts. Rendered under a key of what nixie holds, so a change from
// another device shows here.
export function QuietHoursForm(props: QuietHoursFormProps): ReactNode {
  const explanation = useId();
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
      onSubmit={(event) => {
        event.preventDefault();

        if (!sameTime && !change.isPending) {
          change.mutate({ from, until });
        }
      }}
    >
      <Stack>
        <p id={explanation}>
          Quiet hours use nixie’s time zone on all devices. Urgent messages, urgent approvals and
          calls are exempt from this schedule.
        </p>
        <div>
          <p role="status">
            <strong>
              {quietHours === null
                ? 'Quiet hours are off.'
                : `Every day from ${formatRange(quietHours)}.`}
            </strong>
          </p>
          {isEdited && !sameTime && !change.isPending ? (
            <p role="status">
              <strong>Unsaved changes</strong>
              {from && until ? ` from ${formatRange({ from, until })}.` : null}
            </p>
          ) : null}
          <Day from={from} until={until} />
        </div>
        <FieldGrid>
          <TextField
            label="From"
            onChange={(event) => {
              setFrom(event.target.value);
            }}
            disabled={change.isPending}
            required
            type="time"
            value={from}
          />
          <TextField
            error={sameTime ? 'Choose a different end time.' : undefined}
            label="Until"
            onChange={(event) => {
              setUntil(event.target.value);
            }}
            disabled={change.isPending}
            required
            type="time"
            value={until}
          />
        </FieldGrid>
        <Inline>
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
          {change.isPending ? <Loading>Saving…</Loading> : null}
        </Inline>
        <PressError error={change.error}>Your quiet hours did not change.</PressError>
      </Stack>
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
