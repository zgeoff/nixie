import { expect, test } from 'bun:test';
import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QuestionsPage } from '../../../system/questions/questions-page.tsx';
import { buildMockQuestion } from '../../../system/test-utils/build-mock-question.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../../system/test-utils/render-with-router.tsx';
import { render } from '../../../system/test-utils/render.tsx';
import { scheduledThreadsModule } from './scheduled-threads-module.ts';
import { ScheduledThreadsPage } from './scheduled-threads-page.tsx';
import type { ScheduleEdit, ScheduleItem } from './types.ts';

function setupTest(items: readonly ScheduleItem[]) {
  let shown = items;
  const cancelled: string[] = [];
  const edits: ScheduleEdit[] = [];
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const clients: QueryClient[] = [];

  const KeepClient = () => {
    clients.push(useQueryClient());

    return null;
  };

  const rendered = render(
    <>
      <KeepClient />
      <ScheduledThreadsPage
        formatAgent={(agentID) => (agentID === 'cataloguer' ? 'Cataloguer' : agentID)}
        readPage={() => Promise.resolve({ items: shown, next: null })}
        renderOrigin={(threadID) => <a href={`/threads/${threadID}`}>Source</a>}
        useActions={(item) => ({
          cancel: () => {
            cancelled.push(item.scheduleID);

            shown = [
              { ...item, state: 'cancelled' },
              ...shown.filter((row) => row.scheduleID !== item.scheduleID),
            ];

            return Promise.resolve();
          },
          edit: (change) => {
            edits.push(change);

            return Promise.resolve();
          },
        })}
        zone="UTC"
      />
    </>,
    { nixie: stub.nixie },
  );

  return {
    rendered,
    user,
    openEdit: async () => {
      const menu = await rendered.findByRole('button', { name: /^Schedule actions for/u });

      await user.click(menu);
      await user.click(rendered.getByRole('menuitem', { name: 'Edit schedule' }));
    },
    cancelled,
    edits,

    // Another tab's change, as the page reads it.
    updateItems: async (next: readonly ScheduleItem[]) => {
      shown = next;

      await act(() => clients[0]?.invalidateQueries());
    },
  };
}

test('it shows a held reason, author, setter and origin and cancels the held schedule', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_1234',
      agentID: 'cataloguer',
      author: { kind: 'agent', agentID: 'cataloguer' },
      setBy: { kind: 'user' },
      originThreadID: 'catalogue',
      message: 'Check the ledger.',
      timing: 'Once on Tuesday at 09:00 (UTC)',
      when: { at: Date.parse('2032-04-20T09:00:00Z') },
      state: 'held',
      reason: 'The cataloguer is unavailable.',
      nextAtMs: null,
    },
  ]);

  const reason = await ctx.rendered.findByText('The cataloguer is unavailable.');

  const author = ctx.rendered.getByText('You scheduled this for Cataloguer.');
  const origin = ctx.rendered.getByRole('link', { name: 'Source' });
  const menu = ctx.rendered.getByRole('button', { name: 'Schedule actions for Check the ledger.' });

  await ctx.user.click(menu);
  await ctx.user.click(ctx.rendered.getByRole('menuitem', { name: 'Cancel schedule' }));

  const dialog = ctx.rendered.getByRole('dialog', { name: 'Cancel schedule?' });

  expect(dialog).toHaveTextContent('Check the ledger.');
  expect(within(dialog).getByRole('button', { name: 'Keep schedule' })).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(menu).toHaveFocus();
  expect(ctx.cancelled).toStrictEqual([]);

  await ctx.user.click(menu);
  await ctx.user.click(ctx.rendered.getByRole('menuitem', { name: 'Cancel schedule' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Cancel schedule' }));
  await ctx.rendered.findByText('Nothing scheduled.');

  await waitFor(() => {
    expect(ctx.rendered.getByRole('heading', { name: 'Scheduled threads' })).toHaveFocus();
  });

  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'Show all' }));
  await ctx.rendered.findByText('Cancelled');

  expect({
    reason: reason.textContent,
    author: author.textContent,
    href: origin.getAttribute('href'),
    cancelled: ctx.cancelled,
    controls: ctx.rendered.queryAllByRole('button', { name: /^Schedule actions for/u }),
  }).toStrictEqual({
    reason: 'The cataloguer is unavailable.',
    author: 'You scheduled this for Cataloguer.',
    href: '/threads/catalogue',
    cancelled: ['sch_1234'],
    controls: [],
  });
});

test('it sends a time-only edit without replacing the message', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_2468',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Check the index.',
      timing: 'Once on Tuesday at 09:00 (UTC)',
      when: { at: Date.parse('2032-04-20T09:00:00Z') },
      state: 'scheduled',
      reason: null,
      nextAtMs: Date.parse('2032-04-20T09:00:00Z'),
    },
  ]);

  await ctx.openEdit();

  expect(ctx.rendered.getByRole('textbox', { name: 'Opening message' })).toHaveFocus();
  expect(ctx.rendered.getByLabelText('Date and time (UTC)')).toHaveValue('2032-04-20T09:00');
  expect(ctx.rendered.queryByText('Keep the current timing')).toBeNull();

  fireEvent.change(ctx.rendered.getByLabelText('Date and time (UTC)'), {
    target: { value: '2032-04-21T10:00' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([{ when: { at: Date.parse('2032-04-21T10:00:00Z') } }]);
});

test('it keeps the message and the start date that another tab saved when you change only the interval', async () => {
  const schedule = {
    repeat: { frequency: 'hourly', interval: 3, starts: '2032-04-20' },
    zone: 'America/Lima',
    catchUp: 'once',
  } as const;

  const item = {
    scheduleID: 'sch_1357',
    agentID: 'cataloguer',
    author: { kind: 'user' },
    setBy: { kind: 'user' },
    originThreadID: null,
    message: 'Check the shelves.',
    timing: 'Every 3 hours',
    when: { schedule },
    state: 'scheduled',
    reason: null,
    nextAtMs: Date.parse('2032-04-20T14:00:00Z'),
  } as const;

  const ctx = setupTest([item]);

  await ctx.openEdit();

  await ctx.updateItems([
    {
      ...item,
      message: 'Check the returns desk.',
      when: {
        schedule: { ...schedule, repeat: { ...schedule.repeat, starts: '2032-05-01' } },
      },
    },
  ]);

  await ctx.rendered.findByText('Check the returns desk.', { selector: 'li span' });

  fireEvent.change(ctx.rendered.getByRole('spinbutton', { name: 'Hours between openings' }), {
    target: { value: '2' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([
    {
      when: {
        schedule: {
          ...schedule,
          repeat: { ...schedule.repeat, interval: 2, starts: '2032-05-01' },
        },
      },
    },
  ]);
});

test('it keeps the message that another tab saved after you typed in yours and put it back', async () => {
  const item = {
    scheduleID: 'sch_8642',
    agentID: 'cataloguer',
    author: { kind: 'user' },
    setBy: { kind: 'user' },
    originThreadID: null,
    message: 'Check the index.',
    timing: 'Once on Tuesday at 09:00 (UTC)',
    when: { at: Date.parse('2032-04-20T09:00:00Z') },
    state: 'scheduled',
    reason: null,
    nextAtMs: Date.parse('2032-04-20T09:00:00Z'),
  } as const;

  const ctx = setupTest([item]);

  await ctx.openEdit();

  const message = ctx.rendered.getByRole('textbox', { name: 'Opening message' });

  await ctx.user.type(message, '!');
  await ctx.user.type(message, '{Backspace}');
  await ctx.updateItems([{ ...item, message: 'Check the returns desk.' }]);
  await ctx.rendered.findByText('Check the returns desk.', { selector: 'li span' });

  fireEvent.change(ctx.rendered.getByLabelText('Date and time (UTC)'), {
    target: { value: '2032-04-21T10:00' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([{ when: { at: Date.parse('2032-04-21T10:00:00Z') } }]);
});

test('it sends the start date for an hourly interval and keeps the saved recurrence choices', async () => {
  const schedule = {
    repeat: { frequency: 'hourly', byDay: ['tue'] },
    zone: 'America/Lima',
    catchUp: 'skip',
    hours: { from: '09:00', until: '16:00' },
  } as const;

  const ctx = setupTest([
    {
      scheduleID: 'sch_2169',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Check the booking sheet.',
      timing: 'Every hour on Tuesdays',
      when: { schedule },
      state: 'scheduled',
      reason: null,
      nextAtMs: Date.parse('2032-04-20T14:00:00Z'),
    },
  ]);

  await ctx.openEdit();

  const interval = ctx.rendered.getByRole('spinbutton', { name: 'Hours between openings' });

  await ctx.user.clear(interval);
  await ctx.user.type(interval, '2');

  fireEvent.change(ctx.rendered.getByLabelText('Start date (America/Lima)'), {
    target: { value: '2032-04-20' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([
    {
      when: {
        schedule: {
          ...schedule,
          repeat: { ...schedule.repeat, interval: 2, starts: '2032-04-20' },
        },
      },
    },
  ]);
});

test('it shows the next opening in the fixed repeat zone even on a browser in another zone', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_3214',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'agent', agentID: 'cataloguer' },
      originThreadID: null,
      message: 'Inspect the rain gauges.',
      timing: 'every day at 23:00 (always America/Lima)',
      when: {
        schedule: {
          repeat: { frequency: 'daily', at: ['23:00'] },
          zone: 'America/Lima',
          catchUp: 'once',
        },
      },
      state: 'scheduled',
      reason: null,
      nextAtMs: Date.parse('2032-04-21T04:00:00Z'),
    },
  ]);

  const next = await ctx.rendered.findByText(/America\/Lima/u, { selector: 'time' });

  expect(next).toHaveTextContent(/20.*23:00.*America\/Lima/u);
});

test('it explains when a single opening will replace a repeat and keeps the draft when a time is invalid', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_1112',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Check the logbook.',
      timing: 'every weekday at 11:00 (UTC)',
      when: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['mon', 'tue'], at: ['11:00'] },
          zone: 'owner',
          catchUp: 'once',
        },
      },
      state: 'scheduled',
      reason: null,
      nextAtMs: null,
    },
  ]);

  await ctx.openEdit();

  expect(ctx.rendered.getByRole('textbox', { name: /Times in UTC/u })).toHaveValue('11:00');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Once' }));

  const warning = ctx.rendered.getByText('This replaces the repeat with one opening.');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Repeating' }));

  const times = ctx.rendered.getByRole('textbox', { name: /Times in UTC/u });

  await ctx.user.clear(times);
  await ctx.user.type(times, '11:00, 24:05');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  const issue = ctx.rendered.getByRole('alert');

  expect({
    warning: warning.textContent,
    invalid: times.getAttribute('aria-invalid'),
    error: issue.textContent,
    edits: ctx.edits,
  }).toStrictEqual({
    warning: 'This replaces the repeat with one opening.',
    invalid: 'true',
    error: 'Enter each time as HH:MM, separated by commas.',
    edits: [],
  });
});

test('it keeps the exact next opening when turning a repeat into a single date', async () => {
  const nextAtMs = Date.parse('2032-06-20T14:01:34Z');

  const ctx = setupTest([
    {
      scheduleID: 'sch_1042',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Read the gauge.',
      timing: 'Every minute',
      when: { schedule: { repeat: { frequency: 'minutely' }, zone: 'owner', catchUp: 'once' } },
      state: 'scheduled',
      reason: null,
      nextAtMs,
    },
  ]);

  await ctx.openEdit();
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Once' }));

  expect(ctx.rendered.getByLabelText('Date and time (UTC)')).toHaveValue('2032-06-20T14:01');

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([{ when: { at: nextAtMs } }]);
});

test('it looks past pages of completed schedules to find the first active one', async () => {
  const stub = buildStubNixie({});
  const user = userEvent.setup();

  const item = {
    agentID: 'tally',
    author: { kind: 'user' },
    setBy: { kind: 'user' },
    originThreadID: null,
    timing: 'Every evening at 20:00',
    when: {
      schedule: { repeat: { frequency: 'daily', at: ['20:00'] }, zone: 'owner', catchUp: 'once' },
    },
    reason: null,
    nextAtMs: null,
  } as const;

  const pages = [
    { ...item, scheduleID: 'sch_3', message: 'Collect apples.', state: 'cancelled' },
    { ...item, scheduleID: 'sch_2', message: 'Pick herbs.', state: 'opened' },
    { ...item, scheduleID: 'sch_1', message: 'Dry mint.', state: 'scheduled' },
  ] as const;

  const rendered = render(
    <ScheduledThreadsPage
      zone="UTC"
      formatAgent={(agentID) => agentID}
      renderOrigin={() => null}
      readPage={(cursor) => {
        const index = Number(cursor ?? 0);

        return Promise.resolve({
          items: pages.slice(index, index + 1),
          next: index + 1 < pages.length ? String(index + 1) : null,
        });
      }}
      useActions={() => ({ cancel: () => Promise.resolve(), edit: () => Promise.resolve() })}
    />,
    { nixie: stub.nixie },
  );

  await rendered.findByText('Dry mint.');

  expect(rendered.getAllByRole('listitem').map((row) => row.id)).toStrictEqual(['sch_1']);

  await user.click(rendered.getByRole('checkbox', { name: 'Show all' }));

  expect(rendered.getAllByRole('listitem').map((row) => row.id)).toStrictEqual([
    'sch_3',
    'sch_2',
    'sch_1',
  ]);
});

test('it retries the older page and focuses the linked schedule without dropping the first one', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});

  const item = {
    scheduleID: 'sch_4012',
    agentID: 'tally',
    author: { kind: 'user' },
    setBy: { kind: 'user' },
    originThreadID: null,
    message: 'Review today’s rainfall.',
    timing: 'Every morning at 07:00',
    when: {
      schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'owner', catchUp: 'once' },
    },
    state: 'scheduled',
    reason: null,
    nextAtMs: null,
  } as const;

  const older = {
    ...item,
    scheduleID: 'sch_2212',
    message: 'Record water levels.',
    state: 'opened',
  } as const;

  const cursors: (string | undefined)[] = [];
  let fails = true;

  const rendered = render(
    <ScheduledThreadsPage
      zone="UTC"
      focusScheduleID={older.scheduleID}
      formatAgent={(agentID) => agentID}
      renderOrigin={() => null}
      readPage={(cursor) => {
        cursors.push(cursor);

        if (cursor === undefined) {
          return Promise.resolve({ items: [item], next: '10' });
        }

        if (fails) {
          return Promise.reject(new Error('The connection dropped.'));
        }

        return Promise.resolve({ items: [older], next: null });
      }}
      useActions={() => ({ cancel: () => Promise.resolve(), edit: () => Promise.resolve() })}
    />,
    { nixie: stub.nixie },
  );

  const failure = await rendered.findByRole('alert');

  expect(failure).toHaveTextContent('The older schedules did not load.');
  expect(rendered.queryByRole('button', { name: 'Try again' })).toBeNull();

  const retry = rendered.getByRole('button', { name: 'Load more schedules' });

  fails = false;

  await user.click(retry);
  await rendered.findByText(older.message);

  expect(rendered.getByRole('checkbox', { name: 'Show all' })).toBeChecked();

  expect({
    cursors,
    focus: document.activeElement?.id,
    rows: rendered.getAllByRole('listitem').map((row) => row.id),
  }).toStrictEqual({
    cursors: [undefined, '10', '10'],
    focus: older.scheduleID,
    rows: [item.scheduleID, older.scheduleID],
  });
});

test('it drops a hidden start date after restoring the original hourly interval', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_9150',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Open the gates.',
      timing: 'Every hour',
      when: { schedule: { repeat: { frequency: 'hourly' }, zone: 'owner', catchUp: 'once' } },
      state: 'scheduled',
      reason: null,
      nextAtMs: Date.parse('2032-04-21T11:00:00Z'),
    },
  ]);

  await ctx.openEdit();

  const hours = ctx.rendered.getByRole('spinbutton', { name: 'Hours between openings' });

  await ctx.user.clear(hours);
  await ctx.user.type(hours, '2');
  await ctx.user.type(ctx.rendered.getByLabelText('Start date (UTC)'), '2032-09-01');
  await ctx.user.clear(hours);
  await ctx.user.type(hours, '1');

  await ctx.user.type(
    ctx.rendered.getByRole('textbox', { name: 'Opening message' }),
    ' Lock up afterwards.',
  );

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([{ message: 'Open the gates. Lock up afterwards.' }]);
});

test('it changes the weekdays of a weekly repeat and keeps the fields the form leaves out', async () => {
  const schedule = {
    repeat: { frequency: 'weekly', byDay: ['fri', 'mon'], byMonth: [4, 5], at: ['07:15'] },
    zone: 'America/Lima',
    catchUp: 'skip',
    hours: { from: '06:00', until: '20:00' },
  } as const;

  const ctx = setupTest([
    {
      scheduleID: 'sch_7301',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Water the seedlings.',
      state: 'scheduled',
      reason: null,
      nextAtMs: null,
      timing: 'every Monday and Friday at 07:15',
      when: { schedule },
    },
  ]);

  await ctx.openEdit();

  const days = within(ctx.rendered.getByRole('group', { name: 'Days' }));

  expect(ctx.rendered.getByRole('combobox', { name: 'Repeats' })).toHaveValue('weekly');

  expect(
    days
      .getAllByRole('checkbox', { checked: true })
      .map((day) => day.closest('label')?.textContent),
  ).toStrictEqual(['Monday', 'Friday']);

  await ctx.user.click(days.getByRole('checkbox', { name: 'Monday' }));
  await ctx.user.click(days.getByRole('checkbox', { name: 'Wednesday' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([
    { when: { schedule: { ...schedule, repeat: { ...schedule.repeat, byDay: ['wed', 'fri'] } } } },
  ]);
});

test('it asks for a day when a weekly repeat has none and sends nothing', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_7301',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Water the seedlings.',
      state: 'scheduled',
      reason: null,
      nextAtMs: null,
      timing: 'every Monday at 07:15',
      when: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['mon'], at: ['07:15'] },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
  ]);

  await ctx.openEdit();
  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'Monday' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  expect({ issue: ctx.rendered.getByRole('alert').textContent, edits: ctx.edits }).toStrictEqual({
    issue: 'Choose at least one day.',
    edits: [],
  });
});

test('it turns an hourly repeat into a weekly one with the days and times you choose', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_7301',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Water the seedlings.',
      state: 'scheduled',
      reason: null,
      nextAtMs: null,
      timing: 'every 3 hours',
      when: {
        schedule: {
          repeat: { frequency: 'hourly', interval: 3, starts: '2032-04-20' },
          zone: 'owner',
          catchUp: 'skip',
        },
      },
    },
  ]);

  await ctx.openEdit();
  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Repeats' }), 'Weekly');

  expect(ctx.rendered.getByRole('spinbutton', { name: 'Weeks between openings' })).toHaveValue(1);

  await ctx.user.click(ctx.rendered.getByRole('checkbox', { name: 'Sunday' }));
  await ctx.user.type(ctx.rendered.getByRole('textbox', { name: 'Times in UTC' }), '08:30, 16:00');
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([
    {
      when: {
        schedule: {
          repeat: {
            frequency: 'weekly',
            starts: '2032-04-20',
            byDay: ['sun'],
            at: ['08:30', '16:00'],
          },
          zone: 'owner',
          catchUp: 'skip',
        },
      },
    },
  ]);
});

test('it asks for a start date when a weekly repeat becomes monthly', async () => {
  const ctx = setupTest([
    {
      scheduleID: 'sch_7301',
      agentID: 'cataloguer',
      author: { kind: 'user' },
      setBy: { kind: 'user' },
      originThreadID: null,
      message: 'Water the seedlings.',
      state: 'scheduled',
      reason: null,
      nextAtMs: null,
      timing: 'every Monday at 07:15',
      when: {
        schedule: {
          repeat: { frequency: 'weekly', byDay: ['mon'], at: ['07:15'] },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
  ]);

  await ctx.openEdit();
  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Repeats' }), 'Monthly');

  expect(ctx.rendered.queryByRole('group', { name: 'Days' })).toBeNull();

  fireEvent.change(ctx.rendered.getByLabelText('Start date (UTC)'), {
    target: { value: '2032-05-14' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));

  await waitFor(() => {
    expect(ctx.rendered.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.edits).toStrictEqual([
    {
      when: {
        schedule: {
          repeat: { frequency: 'monthly', at: ['07:15'], starts: '2032-05-14' },
          zone: 'owner',
          catchUp: 'once',
        },
      },
    },
  ]);
});

test('it shows one opening time and names a self-scheduling agent once', async () => {
  const at = Date.parse('2032-04-20T09:00:00Z');
  const author = { kind: 'agent', agentID: 'cataloguer' } as const;

  const ctx = setupTest([
    {
      scheduleID: 'sch_1740',
      agentID: author.agentID,
      author,
      setBy: author,
      originThreadID: null,
      message: 'Review the log.',
      timing: 'once on Tue 20 Apr 2032 at 09:00 (UTC)',
      when: { at },
      state: 'scheduled',
      reason: null,
      nextAtMs: at,
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem');

  expect({
    times: row.textContent?.match(/09:00/gu),
    agents: row.textContent?.match(/Cataloguer/gu),
    zone: row.textContent?.match(/UTC/gu),
  }).toStrictEqual({ times: ['09:00'], agents: ['Cataloguer'], zone: ['UTC'] });
});

test.each([
  {
    choice: 'Read',
    by: 'actor-helper',
    named: undefined,
    label: 'Wicker',
    value: 'Recorded fallback',
    target: 'Wicker',
  },
  {
    choice: 'Read',
    by: 'actor-you',
    named: undefined,
    label: 'You',
    value: 'Recorded fallback',
    target: 'Your default agent',
  },
  {
    choice: 'Read',
    by: 'actor-helper',
    named: 'beech',
    label: 'Wicker',
    value: 'beech',
    target: 'Beech',
  },
  {
    choice: 'Read',
    by: 'actor-helper',
    named: 'beech',
    label: 'Wicker',
    value: 'changed',
    target: 'An agent that no longer exists',
  },
  {
    choice: 'Schedule',
    by: 'actor-helper',
    named: 'beech',
    label: 'Wicker',
    value: 'recorded-target',
    target: 'An agent that no longer exists',
  },
  {
    choice: 'Reject',
    by: 'actor-helper',
    named: 'beech',
    label: 'Wicker',
    value: 'recorded-target',
    target: 'An agent that no longer exists',
  },
])('it keeps the schedule message and target for $by with $value after $choice', async (row) => {
  const user = userEvent.setup();

  const question = buildMockQuestion({
    actorID: row.by,
    operation: 'conversation.schedule',
    choices: [
      { choice: 'approve', label: 'Schedule', takesEdits: true },
      { choice: 'reject', label: 'Reject' },
    ],
    description: {
      kind: 'drawn',
      value: {
        sentence: 'Schedule a thread',
        fields: [
          {
            label: 'Message',
            value: 'Check the watering can',
            edit: { kind: 'text', path: ['message'] },
          },
          { label: 'When', value: 'once on Friday at noon' },
          { label: 'Agent', value: row.value },
        ],
      },
      version: 'schedule-1',
    },
  });

  const stub = buildStubNixie({
    'kernel.actors': [
      { id: row.by, label: row.label, role: row.by === 'actor-you' ? 'owner' : 'assistant' },
    ],
    'kernel.questions': [question],
    'kernel.result': {
      input: {
        kind: 'present',
        value: {
          message: 'Check the watering can',
          when: { at: 1_800_000_000_000 },
          ...(row.named === undefined ? {} : { agentID: row.named }),
        },
      },
      result: null,
    },
  });

  const rendered = renderWithRouter(<QuestionsPage />, {
    nixie: stub.nixie,
    modules: [
      scheduledThreadsModule,
      {
        name: 'garden',
        useThreadAgents: () => ({
          agents: [{ name: 'Beech', agentID: 'beech', state: 'active' }],
          isError: false,
          refetch: () => {},
        }),
      },
    ],
  });

  const line = await rendered.findByRole('button', { name: /Check the watering can/u });

  expect(line).toHaveTextContent('Schedule “Check the watering can” · once on Friday at noon');

  await user.click(line);

  const fields = await rendered.findByLabelText('Request fields');

  await waitFor(() => {
    expect(fields).toHaveTextContent(row.target);
  });

  const recorded = rendered.getByText('Agent (as recorded)');

  expect(recorded.closest('details')).not.toHaveAttribute('open');
  expect(recorded.nextElementSibling).toHaveTextContent(row.value);
  expect(stub.calls.filter((call) => call.operation === 'kernel.answer')).toHaveLength(0);

  if (row.choice === 'Read') {
    return;
  }

  const shown = row.choice === 'Schedule' ? 'Check the stream' : 'Check the watering can';

  await user.click(rendered.getByRole('button', { name: 'Edit' }));

  const text = rendered.getByRole('textbox', { name: 'Message' });

  await user.clear(text);
  await user.type(text, 'Check the stream');

  const result =
    row.choice === 'Schedule'
      ? { kind: 'done' as const, actionID: 'action-1', value: null }
      : { kind: 'rejected' as const, actionID: 'action-1', byActorID: 'actor-you' };

  stub.updateValue('kernel.answer', { kind: 'answered', result });

  await user.click(rendered.getByRole('button', { name: row.choice }));

  if (row.choice === 'Reject') {
    await user.click(rendered.getByRole('button', { name: 'Reject' }));
  }

  await rendered.findByRole('status');

  const folded = await rendered.findByRole('button', { name: /Friday at noon/u });

  expect(folded).toHaveTextContent(shown);

  await user.click(folded);

  const reopened = rendered.getByLabelText('Request fields');

  expect(reopened).toHaveTextContent(shown);
  expect(reopened).toHaveTextContent(row.target);
  expect(reopened).not.toHaveTextContent('Beech');
  expect(stub.calls.filter((call) => call.operation === 'kernel.answer')).toHaveLength(1);
});
