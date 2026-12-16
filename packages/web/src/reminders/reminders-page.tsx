import type { ContractOutputs } from '@heynixie/contract';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { pageStyles } from '../components/page-styles.ts';
import { ShownTime } from '../components/shown-time.tsx';
import { describeCallError } from '../errors/describe-call-error.ts';
import { useNixieClient } from '../utils/use-nixie-client.ts';
import { formatReminderState } from './format-reminder-state.ts';

// The reminders nixie keeps, soonest first. Their text was written by the assistant or the owner,
// so it shows as plain text.
export function RemindersPage(): ReactNode {
  const nixie = useNixieClient();
  const [isAll, setAll] = useState(false);

  const listed = useQuery(
    nixie.queryUtils.reminders.list.queryOptions({
      input: { include: isAll ? 'all' : 'upcoming' },
    }),
  );

  const reminders = listed.data?.reminders ?? [];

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
          The reminders did not load. {describeCallError(listed.error)}{' '}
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

type Reminder = ContractOutputs['reminders']['list']['reminders'][number];

interface ReminderRowProps {
  readonly reminder: Reminder;
}

function ReminderRow(props: ReminderRowProps): ReactNode {
  const reminder = props.reminder;
  const nixie = useNixieClient();
  const queryClient = useQueryClient();
  const [isOpen, setOpen] = useState(false);

  const cancel = useMutation(
    nixie.queryUtils.reminders.cancel.mutationOptions({
      onSuccess: () => {
        setOpen(false);
      },
      onSettled: () =>
        queryClient.invalidateQueries({ queryKey: nixie.queryUtils.reminders.list.key() }),
    }),
  );

  const isCancellable =
    reminder.state === 'scheduled' || reminder.state === 'waiting' || reminder.state === 'failing';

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
              cancel.mutate({ reminderID: reminder.reminderID });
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
      {cancel.isError ? (
        <p role="alert">The reminder did not cancel. {describeCallError(cancel.error)}</p>
      ) : null}
    </li>
  );
}
