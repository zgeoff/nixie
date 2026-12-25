import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey, buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { formatReminderState } from './format-reminder-state.ts';

// The reminders nixie keeps, soonest first. Their text was written by the assistant or the owner,
// so it shows as plain text.
export function RemindersPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);
  const include = isAll ? 'all' : 'upcoming';
  const listed = useQuery(buildOperationQuery(nixie, 'reminders.list', { include }));
  const reminders = listed.data ?? [];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Reminders</h1>
      <label className={pageStyles.check}>
        <input
          checked={isAll}
          onChange={(event) => {
            setAll(event.target.checked);
          }}
          type="checkbox"
        />
        Show delivered and cancelled reminders
      </label>
      {listed.isPending ? <p className={pageStyles.muted}>Loading the reminders…</p> : null}
      {listed.isError ? (
        <p role="alert">
          The reminders did not load. {describeRequestError(listed.error)}{' '}
          <button
            className={pageStyles.button}
            onClick={() => {
              void listed.refetch();
            }}
            type="button"
          >
            Load them again
          </button>
        </p>
      ) : null}
      {listed.isSuccess && reminders.length === 0 ? (
        <p className={pageStyles.muted}>No reminder waits.</p>
      ) : null}
      <ul aria-label="Reminders" className={pageStyles.list}>
        {reminders.map((reminder) => (
          <ReminderRow key={reminder.reminderID} reminder={reminder} />
        ))}
      </ul>
    </main>
  );
}

type Reminder = OutputOf<'reminders.list'>[number];

interface ReminderRowProps {
  readonly reminder: Reminder;
}

function ReminderRow(props: ReminderRowProps): ReactNode {
  const reminder = props.reminder;
  const press = usePress('reminders.cancel', reminder);
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  const cancel = useMutation({
    mutationFn: () => runOperation(press, { reminderID: reminder.reminderID }),
    onSuccess: () => {
      setOpen(false);
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('reminders.list') }),
  });

  const isCancellable = reminder.state === 'scheduled';

  return (
    <li aria-label={reminder.text} className={pageStyles.row}>
      <span>{reminder.text}</span>
      <span className={pageStyles.muted}>
        Due <ShownTime atMs={reminder.dueAtMs} /> · {formatReminderState(reminder.state)}
      </span>
      {isCancellable && !isOpen ? (
        <button
          className={pageStyles.button}
          onClick={() => {
            setOpen(true);
          }}
          type="button"
        >
          Cancel
        </button>
      ) : null}
      {isCancellable && isOpen ? (
        <div aria-label="Cancel this reminder" className={pageStyles.confirmation} role="group">
          <span>Cancel this reminder? nixie will not deliver it.</span>
          <button
            disabled={cancel.isPending}
            onClick={() => {
              cancel.mutate();
            }}
            type="button"
          >
            Cancel the reminder
          </button>
          <button
            disabled={cancel.isPending}
            onClick={() => {
              setOpen(false);

              cancel.reset();
            }}
            type="button"
          >
            Keep
          </button>
        </div>
      ) : null}
      <PressWait press={press} />
      {cancel.isError ? (
        <p role="alert">{describePressError('The reminder did not cancel.', cancel.error)}</p>
      ) : null}
    </li>
  );
}
