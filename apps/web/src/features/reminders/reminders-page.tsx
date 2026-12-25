import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { describeRequestError } from '../../system/errors/describe-request-error.ts';
import { AfterForgetLines } from '../../system/forget/after-forget-lines.tsx';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { pageStyles } from '../../system/shell/page-styles.ts';
import { useNixieClient } from '../../system/utils/use-nixie-client.ts';
import { readWholeReminderList } from './read-whole-reminder-list.ts';
import { ReminderRow } from './reminder-row.tsx';

// The reminders that wait, and the one-time ones that came in the last day, the one set last first.
// You set and change them in the conversation.
export function RemindersPage(): ReactNode {
  const nixie = useNixieClient();

  // the last forget on this page, whose reminder has left the list
  const [forgotten, setForgotten] = useState<{ readonly mayLeaveQuotes: boolean } | null>(null);

  const listed = useQuery({
    queryKey: [...buildOperationKey('reminders.list'), 'whole'],
    queryFn: () => readWholeReminderList(nixie),
  });

  const reminders = listed.data ?? [];

  return (
    <main className={pageStyles.page}>
      <h1 className={pageStyles.heading}>Reminders</h1>
      {forgotten?.mayLeaveQuotes === true ? (
        <p role="status">{DAMAGED_MAY_LEAVE_QUOTES_TEXT}</p>
      ) : null}
      {forgotten === null ? null : <AfterForgetLines />}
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
          <ReminderRow
            key={reminder.reminderID}
            onForgotten={(mayLeaveQuotes) => {
              setForgotten({ mayLeaveQuotes });
            }}
            reminder={reminder}
          />
        ))}
      </ul>
    </main>
  );
}
