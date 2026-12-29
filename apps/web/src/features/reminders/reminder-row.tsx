import type { OutputOf } from '@heynixie/contract';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { css } from '../../styled-system/css';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { PressWait } from '../../system/act/press-wait.tsx';
import { runOperation } from '../../system/act/run-operation.ts';
import { usePress } from '../../system/act/use-press.ts';
import { describePressError } from '../../system/errors/describe-press-error.ts';
import { ForgetConfirmation } from '../../system/forget/forget-confirmation.tsx';
import { useCatchingUp } from '../../system/live/use-catching-up.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { ShownTime } from '../../system/shell/shown-time.tsx';
import { REMINDER_SUBJECT_TYPE } from './constants.ts';
import { ReminderDestination } from './reminder-destination.tsx';

type Reminder = OutputOf<'reminders.list'>['reminders'][number];

export interface ReminderRowProps {
  readonly reminder: Reminder;
  readonly onForgotten: () => void;
}

const nameStyle = css({ fontWeight: 'semibold', overflowWrap: 'anywhere' });
const noteStyle = css({ overflowWrap: 'anywhere' });

// One reminder. The assistant wrote its name and its note, so they show as plain text. A cancel
// takes one press, because you can ask for the reminder again.
export function ReminderRow(props: ReminderRowProps): ReactNode {
  const reminder = props.reminder;
  const press = usePress('reminders.cancel', reminder.reminderID);
  const queryClient = useQueryClient();
  const isCatchingUp = useCatchingUp('reminders.list');
  const [isForgetOpen, setForgetOpen] = useState(false);

  const cancel = useMutation({
    mutationFn: () => runOperation(press, { reminderID: reminder.reminderID }),
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: buildOperationKey('reminders.list') }),
  });

  return (
    <li aria-label={reminder.name} className={pageStyles.row}>
      <span className={nameStyle}>{reminder.name}</span>
      <span className={noteStyle}>{reminder.note}</span>
      {reminder.threadID === undefined ? null : (
        <ReminderDestination threadID={reminder.threadID} />
      )}
      <ReminderTimes reminder={reminder} />
      {reminder.heldReason === undefined ? null : (
        <span className={pageStyles.muted}>Held · {reminder.heldReason}</span>
      )}
      {isForgetOpen ? (
        <ForgetConfirmation
          label="Forget this reminder"
          onClosed={() => {
            setForgetOpen(false);
          }}
          onForgotten={() => {
            props.onForgotten();
            void queryClient.invalidateQueries({ queryKey: buildOperationKey('reminders.list') });
          }}
          question="Forget this reminder for good? nixie erases its name and its note, and it never comes again."
          shownBy="reminders.list"
          subject={{ type: REMINDER_SUBJECT_TYPE, id: reminder.reminderID }}
        />
      ) : (
        <div className={pageStyles.actions}>
          {reminder.state === 'delivered' ? null : (
            <button
              className={pageStyles.button}
              disabled={isCatchingUp || cancel.isPending}
              onClick={() => {
                cancel.mutate();
              }}
              type="button"
            >
              Cancel
            </button>
          )}
          <button
            className={pageStyles.button}
            disabled={isCatchingUp}
            onClick={() => {
              setForgetOpen(true);
            }}
            type="button"
          >
            Forget
          </button>
        </div>
      )}
      <PressWait press={press} />
      {cancel.isError ? (
        <p role="alert">{describePressError('The reminder did not cancel.', cancel.error)}</p>
      ) : null}
    </li>
  );
}

interface ReminderTimesProps {
  readonly reminder: Reminder;
}

// When the reminder comes, in words, with its next time and the last times it came.
function ReminderTimes(props: ReminderTimesProps): ReactNode {
  const reminder = props.reminder;
  const cameOnceAtMs = reminder.state === 'delivered' ? reminder.cameAtMs.at(-1) : undefined;

  // the line above says it already
  const isOnlyTime = cameOnceAtMs !== undefined && reminder.cameAtMs.length === 1;

  return (
    <>
      <span className={pageStyles.muted}>
        {reminder.timing}
        {reminder.nextAtMs === null ? null : (
          <>
            {' '}
            · next at <ShownTime atMs={reminder.nextAtMs} />
          </>
        )}
        {cameOnceAtMs === undefined ? null : (
          <>
            {' '}
            · came at <ShownTime atMs={cameOnceAtMs} />
          </>
        )}
      </span>
      {reminder.cameAtMs.length === 0 || isOnlyTime ? null : (
        <span className={pageStyles.muted}>
          Last came:{' '}
          {reminder.cameAtMs.map((atMs, index) => (
            <span key={atMs}>
              {index === 0 ? null : ', '}
              <ShownTime atMs={atMs} />
            </span>
          ))}
        </span>
      )}
    </>
  );
}
