import {
  ErrorNote,
  FormDialog,
  SegmentedControl,
  TextArea,
  TextField,
} from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { formatLocalTime } from '../../../system/questions/format-local-time.ts';
import { parseLocalTime } from '../../../system/questions/parse-local-time.ts';
import { isSameValue } from '../../../system/utils/is-same-value.ts';
import { pickField } from '../../../system/utils/pick-field.ts';
import { buildRepeat } from './build-repeat.ts';
import { RepeatFields } from './repeat-fields.tsx';
import { toRepeatDraft } from './to-repeat-draft.ts';
import type {
  RepeatDraft,
  RepeatIssue,
  ScheduleEdit,
  ScheduleItem,
  ScheduleTiming,
} from './types.ts';

interface ScheduleEditFormProps {
  readonly item: ScheduleItem;
  readonly zone: string;
  readonly isDisabled: boolean;
  readonly isPending: boolean;
  readonly status: ReactNode;
  readonly onEdit: (edit: ScheduleEdit) => void;
  readonly onClose: () => void;
}

interface TypedFields extends Partial<RepeatDraft> {
  readonly message?: string;
  readonly time?: string;
}

interface Issue {
  readonly field: RepeatIssue['field'] | 'form' | 'time';
  readonly message: string;
}

export function ScheduleEditForm(props: ScheduleEditFormProps): ReactNode {
  const item = props.item;
  const when = item.when;
  const repeat = 'schedule' in when ? when.schedule : null;
  const savedAtMs = 'at' in when ? when.at : item.nextAtMs;
  const [replacesRepeat, setReplacesRepeat] = useState(false);
  const isOnce = repeat === null || replacesRepeat;

  // Holds only what you typed, so a field you left alone follows a change made in another tab.
  const [typed, setTyped] = useState<TypedFields>({});
  const [issue, setIssue] = useState<Issue | null>(null);
  const savedRepeat = repeat === null ? null : toRepeatDraft(repeat);

  const saved = {
    message: item.message,
    time: savedAtMs === null ? '' : formatLocalTime(savedAtMs, props.zone),
  };

  const unsaved = omitSaved(typed, { ...saved, ...savedRepeat });

  // Forgets a field that you put back, so it follows a later change made in another tab too.
  if (!isSameValue(unsaved, typed)) {
    setTyped(unsaved);
  }

  const message = typed.message ?? saved.message;
  const time = typed.time ?? saved.time;

  const updateTyped = (change: TypedFields) => {
    setIssue(null);
    setTyped((current) => ({ ...current, ...change }));
  };

  const submit = () => {
    const timing =
      repeat === null || savedRepeat === null || isOnce
        ? pickOnce(time, savedAtMs, props.zone)
        : buildRepeat(repeat, { ...savedRepeat, ...typed });

    if ('field' in timing) {
      setIssue(timing);

      return;
    }

    const edit = {
      ...(message === item.message ? {} : { message }),
      ...(isSameValue(timing, when) ? {} : { when: timing }),
    };

    if (Object.keys(edit).length === 0) {
      setIssue({ field: 'form', message: 'Change the message or the timing.' });

      return;
    }

    props.onEdit(edit);
  };

  return (
    <FormDialog
      cancelLabel="Discard"
      canSubmit={!props.isDisabled}
      hasChanges={replacesRepeat || Object.keys(typed).length > 0}
      heading="Edit schedule"
      isPending={props.isPending}
      onClose={props.onClose}
      onSubmit={submit}
      status={
        <>
          {issue?.field === 'form' ? <ErrorNote>{issue.message}</ErrorNote> : null}
          {props.status}
        </>
      }
      submitLabel="Save changes"
    >
      <TextArea
        data-dialog-focus=""
        disabled={props.isDisabled}
        label="Opening message"
        onChange={(event) => {
          updateTyped({ message: event.currentTarget.value });
        }}
        placeholder="Check the seed trays and record which ones have sprouted."
        required
        rows={4}
        value={message}
      />
      {repeat === null ? null : (
        <SegmentedControl
          isDisabled={props.isDisabled}
          label="Timing"
          onChange={(replaces) => {
            setIssue(null);
            setReplacesRepeat(replaces);
          }}
          options={[
            { label: 'Repeating', value: false },
            { label: 'Once', value: true },
          ]}
          value={replacesRepeat}
        />
      )}
      {isOnce || savedRepeat === null ? (
        <TextField
          disabled={props.isDisabled}
          error={issue?.field === 'time' ? issue.message : undefined}
          hint={repeat === null ? undefined : 'This replaces the repeat with one opening.'}
          label={`Date and time (${props.zone})`}
          onChange={(event) => {
            updateTyped({ time: event.currentTarget.value });
          }}
          required
          type="datetime-local"
          value={time}
        />
      ) : (
        <RepeatFields
          draft={{ ...savedRepeat, ...typed }}
          isDisabled={props.isDisabled}
          issue={issue}
          onChange={updateTyped}
          saved={repeat}
          timing={item.timing}
          zone={props.zone}
        />
      )}
    </FormDialog>
  );
}

function omitSaved(typed: TypedFields, saved: TypedFields): TypedFields {
  return Object.fromEntries(
    Object.entries(typed).filter(([field, value]) => value !== pickField(saved, field)),
  );
}

function pickOnce(time: string, savedAtMs: number | null, zone: string): ScheduleTiming | Issue {
  // The picker loses seconds and cannot distinguish the two sides of a daylight saving fold.
  if (savedAtMs !== null && time === formatLocalTime(savedAtMs, zone)) {
    return { at: savedAtMs };
  }

  const at = parseLocalTime(time, zone);

  return at === null || formatLocalTime(at, zone) !== time
    ? { field: 'time', message: 'Choose a date and time that occurs in this time zone.' }
    : { at };
}
