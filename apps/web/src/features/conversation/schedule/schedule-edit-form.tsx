import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { css } from '../../../styled-system/css';
import { Pressable } from '../../../system/design/pressable/pressable.tsx';
import { TextField } from '../../../system/design/text-field/text-field.tsx';
import { formatLocalTime } from '../../../system/questions/format-local-time.ts';
import { parseLocalTime } from '../../../system/questions/parse-local-time.ts';
import { pageStyles } from '../../../system/shell/page-styles.ts';
import { isSameValue } from '../../../system/utils/is-same-value.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import type { EditableRepeat, ScheduleEdit, ScheduleItem, ScheduleTiming } from './types.ts';

interface Props<Repeat extends EditableRepeat> {
  readonly item: ScheduleItem<Repeat>;
  readonly zone: string;
  readonly isDisabled: boolean;
  readonly onEdit: (edit: ScheduleEdit<Repeat>) => void;
  readonly onClose: () => void;
}

interface TypedFields {
  readonly message?: string;
  readonly newTime?: string;
  readonly repeatTimes?: string;
  readonly repeatInterval?: string;
  readonly repeatStarts?: string;
}

export function ScheduleEditForm<Repeat extends EditableRepeat>(props: Props<Repeat>): ReactNode {
  const opening = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    opening.current?.focus();
  }, []);

  const when = props.item.when;
  const repeat = 'schedule' in when ? when.schedule : null;
  const oneTime = 'at' in when ? formatLocalTime(when.at, props.zone) : '';
  const [timingChange, setTimingChange] = useState('');

  // Holds only what you typed, so a field you left alone follows a change made in another tab.
  const [typed, setTyped] = useState<TypedFields>({});
  const [issue, setIssue] = useState<{ timing: boolean; message: string } | null>(null);
  const timingError = issue?.timing === true ? { error: issue.message } : {};

  const saved = {
    message: props.item.message,
    newTime: oneTime,
    repeatTimes: (repeat?.repeat.at ?? []).join(', '),
    repeatInterval: String(repeat?.repeat.interval ?? 1),
    repeatStarts: repeat?.repeat.starts ?? '',
  };

  const unsaved = omitSaved(typed, saved);

  // Forgets a field that you put back, so it follows a later change made in another tab too.
  if (!isSameValue(unsaved, typed)) {
    setTyped(unsaved);
  }

  const message = typed.message ?? saved.message;
  const newTime = typed.newTime ?? saved.newTime;
  const repeatTimes = typed.repeatTimes ?? saved.repeatTimes;
  const repeatInterval = typed.repeatInterval ?? saved.repeatInterval;
  const repeatStarts = typed.repeatStarts ?? saved.repeatStarts;

  const updateTyped = (change: TypedFields) => {
    setIssue(null);
    setTyped((current) => ({ ...current, ...change }));
  };

  const isElapsedRepeat =
    repeat?.repeat.frequency === 'hourly' || repeat?.repeat.frequency === 'minutely';

  return (
    <form
      aria-label="Edit schedule"
      className={css({
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr)',
        gap: '4',
        backgroundColor: 'surface',
        borderRadius: 'panel',
        padding: { base: '3', md: '5' },
        '& input, & select, & textarea': { minWidth: '0', maxWidth: 'full' },
      })}
      onSubmit={(event) => {
        event.preventDefault();

        const timing = pickTiming({
          zone: props.zone,
          timingChange,
          newTime,
          oneTime,
          repeat,
          repeatTimes,
          repeatInterval,
          repeatStarts,
          isElapsedRepeat,
        });

        if (typeof timing === 'string') {
          setIssue({ timing: true, message: timing });

          return;
        }

        const edit = {
          ...(message === props.item.message ? {} : { message }),
          ...(timing === undefined || isSameValue(timing, when) ? {} : { when: timing }),
        };

        if (Object.keys(edit).length === 0) {
          setIssue({ timing: false, message: 'Change the message or the timing.' });

          return;
        }

        setIssue(null);

        props.onEdit(edit);
      }}
    >
      <label className={pageStyles.field}>
        Opening message
        <textarea
          ref={opening}
          placeholder="Check the seed trays and record which ones have sprouted."
          rows={4}
          className={css({ resize: 'vertical' })}
          disabled={props.isDisabled}
          onChange={(event) => {
            updateTyped({ message: event.currentTarget.value });
          }}
          required
          value={message}
        />
      </label>
      <label className={pageStyles.field}>
        Timing
        <select
          className={pageStyles.select}
          disabled={props.isDisabled}
          onChange={(event) => {
            setIssue(null);
            setTimingChange(event.currentTarget.value);
          }}
          value={timingChange}
        >
          <option value="">Keep the current timing</option>
          {repeat === null ? null : <option value="repeat">Change the repeat time</option>}
          <option value="once">Choose a single date and time</option>
        </select>
      </label>
      {timingChange === 'once' ? (
        <TextField
          label={`Date and time (${props.zone})`}
          {...(repeat === null ? {} : { hint: 'This replaces the repeat with one opening.' })}
          disabled={props.isDisabled}
          onChange={(event) => {
            updateTyped({ newTime: event.currentTarget.value });
          }}
          required
          type="datetime-local"
          value={newTime}
          {...timingError}
        />
      ) : null}
      {timingChange === 'repeat' && repeat !== null && isElapsedRepeat ? (
        <TextField
          label={
            repeat.repeat.frequency === 'hourly'
              ? 'Hours between openings'
              : 'Minutes between openings'
          }
          disabled={props.isDisabled}
          min="1"
          max="1000"
          onChange={(event) => {
            updateTyped({ repeatInterval: event.currentTarget.value });
          }}
          required
          type="number"
          value={repeatInterval}
          {...timingError}
        />
      ) : null}
      {timingChange === 'repeat' &&
      repeat !== null &&
      isElapsedRepeat &&
      Number(repeatInterval) > 1 ? (
        <TextField
          label={`Start date (${repeat.zone === 'owner' ? props.zone : repeat.zone})`}
          disabled={props.isDisabled}
          onChange={(event) => {
            updateTyped({ repeatStarts: event.currentTarget.value });
          }}
          required
          type="date"
          value={repeatStarts}
        />
      ) : null}
      {timingChange === 'repeat' && repeat !== null && !isElapsedRepeat ? (
        <TextField
          label={`Times in ${repeat.zone === 'owner' ? props.zone : repeat.zone}`}
          hint="Use a 24-hour clock and separate times with commas."
          placeholder="08:30, 16:00"
          disabled={props.isDisabled}
          onChange={(event) => {
            updateTyped({ repeatTimes: event.currentTarget.value });
          }}
          required
          value={repeatTimes}
          {...timingError}
        />
      ) : null}
      {issue?.timing === false ? <p role="alert">{issue.message}</p> : null}
      <div className={pageStyles.actions}>
        <Pressable
          type="submit"
          kind="sky"
          size="medium"
          label="Save changes"
          disabled={props.isDisabled}
        />
        <Pressable
          kind="plain"
          size="medium"
          label="Close editor"
          disabled={props.isDisabled}
          onClick={props.onClose}
        />
      </div>
    </form>
  );
}

function omitSaved(typed: TypedFields, saved: Required<TypedFields>): TypedFields {
  return Object.fromEntries(
    Object.entries(typed).filter(([field, value]) => value !== pickField(saved, field)),
  );
}

interface TimingDraft<Repeat extends EditableRepeat> {
  readonly zone: string;
  readonly timingChange: string;
  readonly newTime: string;
  readonly oneTime: string;
  readonly repeat: Repeat | null;
  readonly repeatTimes: string;
  readonly repeatInterval: string;
  readonly repeatStarts: string;
  readonly isElapsedRepeat: boolean;
}

const CLOCK_TIME = /^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/u;

function pickTiming<Repeat extends EditableRepeat>(
  draft: TimingDraft<Repeat>,
): ScheduleTiming<Repeat> | string | undefined {
  if (draft.timingChange === 'once') {
    if (draft.oneTime !== '' && draft.newTime === draft.oneTime) {
      return undefined;
    }

    const at = parseLocalTime(draft.newTime, draft.zone);

    return at === null || formatLocalTime(at, draft.zone) !== draft.newTime
      ? 'Choose a date and time that occurs in this time zone.'
      : { at };
  }

  if (draft.timingChange !== 'repeat' || draft.repeat === null) {
    return undefined;
  }

  if (draft.isElapsedRepeat) {
    const interval = Number(draft.repeatInterval);

    return !Number.isInteger(interval) || interval < 1 || interval > 1000
      ? 'Enter a whole number from 1 to 1000.'
      : {
          schedule: {
            ...draft.repeat,
            repeat: {
              ...draft.repeat.repeat,
              ...(interval === (draft.repeat.repeat.interval ?? 1) ? {} : { interval }),
              ...(interval > 1 && draft.repeatStarts !== '' ? { starts: draft.repeatStarts } : {}),
            },
          },
        };
  }

  const at = draft.repeatTimes.split(',').map((time) => time.trim());

  return at.every((time) => CLOCK_TIME.test(time))
    ? { schedule: { ...draft.repeat, repeat: { ...draft.repeat.repeat, at } } }
    : 'Enter each time as HH:MM, separated by commas.';
}
