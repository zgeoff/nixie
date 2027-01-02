import { FieldGrid, Select, TextField, TickGroup, TickRow } from '@heynixie/design-system';
import type { ReactNode } from 'react';
import { FREQUENCIES, WEEKDAYS } from './constants.ts';
import { shouldTakeStartDate } from './should-take-start-date.ts';
import type { RepeatDraft, RepeatSchedule } from './types.ts';

interface RepeatFieldsProps {
  readonly saved: RepeatSchedule;

  // the saved repeat in words, which also name the limits that no field here shows
  readonly timing: string;
  readonly zone: string;
  readonly draft: RepeatDraft;
  readonly issue: { readonly field: string; readonly message: string } | null;
  readonly isDisabled: boolean;
  readonly onChange: (change: Partial<RepeatDraft>) => void;
}

export function RepeatFields(props: RepeatFieldsProps): ReactNode {
  const saved = props.saved;
  const draft = props.draft;
  const isDisabled = props.isDisabled;
  const zone = saved.zone === 'owner' ? props.zone : saved.zone;
  const days = draft.days.split(',');
  const unit = FREQUENCIES.find((frequency) => frequency.value === draft.frequency)?.unit;
  const isElapsed = draft.frequency === 'minutely' || draft.frequency === 'hourly';

  const getError = (field: keyof RepeatDraft) =>
    props.issue?.field === field ? props.issue.message : undefined;

  return (
    <>
      <FieldGrid>
        <Select
          disabled={isDisabled}
          hint={`Now: ${props.timing}`}
          label="Repeats"
          onChange={(event) => {
            const frequency = event.currentTarget.value;

            props.onChange({
              frequency,
              interval:
                frequency === saved.repeat.frequency ? String(saved.repeat.interval ?? 1) : '1',
            });
          }}
          value={draft.frequency}
        >
          {FREQUENCIES.map((frequency) => (
            <option key={frequency.value} value={frequency.value}>
              {frequency.label}
            </option>
          ))}
        </Select>
        <TextField
          disabled={isDisabled}
          error={getError('interval')}
          label={`${unit} between openings`}
          max="1000"
          min="1"
          onChange={(event) => {
            props.onChange({ interval: event.currentTarget.value });
          }}
          required
          type="number"
          value={draft.interval}
        />
      </FieldGrid>
      {draft.frequency === 'weekly' ? (
        <TickGroup error={getError('days')} legend="Days">
          {WEEKDAYS.map((day) => (
            <TickRow
              isDisabled={isDisabled}
              isTicked={days.includes(day.value)}
              key={day.value}
              label={day.label}
              onTick={(isTicked) => {
                props.onChange({
                  days: WEEKDAYS.map((each) => each.value)
                    .filter((each) => (each === day.value ? isTicked : days.includes(each)))
                    .join(','),
                });
              }}
            />
          ))}
        </TickGroup>
      ) : null}
      {isElapsed ? null : (
        <TextField
          disabled={isDisabled}
          error={getError('times')}
          hint="Use a 24-hour clock and separate times with commas."
          label={`Times in ${zone}`}
          onChange={(event) => {
            props.onChange({ times: event.currentTarget.value });
          }}
          placeholder="08:30, 16:00"
          required
          value={draft.times}
        />
      )}
      {shouldTakeStartDate(saved, draft) ? (
        <TextField
          disabled={isDisabled}
          error={getError('starts')}
          hint={Number(draft.interval) > 1 ? undefined : 'It opens on this day each time.'}
          label={`Start date (${zone})`}
          onChange={(event) => {
            props.onChange({ starts: event.currentTarget.value });
          }}
          required
          type="date"
          value={draft.starts}
        />
      ) : null}
    </>
  );
}
