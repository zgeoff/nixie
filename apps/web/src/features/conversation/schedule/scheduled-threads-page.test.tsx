import { expect, test } from 'bun:test';
import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../../system/test-utils/render.tsx';
import { ScheduledThreadsPage } from './scheduled-threads-page.tsx';
import type { EditableRepeat, ScheduleEdit, ScheduleItem } from './types.ts';

function setupTest(items: readonly ScheduleItem<EditableRepeat>[]) {
  let shown = items;
  const cancelled: string[] = [];
  const edits: ScheduleEdit<EditableRepeat>[] = [];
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
        renderOrigin={(threadID) => <a href={`/threads/${threadID}`}>Opening message source</a>}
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
    user: userEvent.setup(),
    cancelled,
    edits,

    // Another tab's change, as the page reads it.
    updateItems: async (next: readonly ScheduleItem<EditableRepeat>[]) => {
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

  const author = ctx.rendered.getByText(
    'Opens for Cataloguer · Written by Cataloguer · Set by You',
  );

  const origin = ctx.rendered.getByRole('link', { name: 'Opening message source' });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Cancel schedule' }));
  await ctx.rendered.findByText('Cancelled');

  expect({
    reason: reason.textContent,
    author: author.textContent,
    href: origin.getAttribute('href'),
    cancelled: ctx.cancelled,
    controls: ctx.rendered.queryAllByRole('button', { name: 'Edit schedule' }),
  }).toStrictEqual({
    reason: 'The cataloguer is unavailable.',
    author: 'Opens for Cataloguer · Written by Cataloguer · Set by You',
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

  const edit = await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  await ctx.user.click(edit);

  expect(ctx.rendered.getByRole('textbox', { name: 'Opening message' })).toHaveFocus();

  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Timing' }), 'once');

  fireEvent.change(ctx.rendered.getByLabelText('Date and time (UTC)'), {
    target: { value: '2032-04-21T10:00' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));
  await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  expect(ctx.edits).toStrictEqual([{ when: { at: Date.parse('2032-04-21T10:00:00Z') } }]);
});

test('it keeps the message and the start date that another tab saved when you change only the interval', async () => {
  const schedule = {
    repeat: { frequency: 'hourly', interval: 3, starts: '2032-04-20' },
    zone: 'America/Lima',
  };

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

  const edit = await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  await ctx.user.click(edit);

  await ctx.updateItems([
    {
      ...item,
      message: 'Check the returns desk.',
      when: {
        schedule: { ...schedule, repeat: { ...schedule.repeat, starts: '2032-05-01' } },
      },
    },
  ]);

  await ctx.rendered.findByText('Check the returns desk.', { selector: 'p' });
  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Timing' }), 'repeat');

  fireEvent.change(ctx.rendered.getByRole('spinbutton', { name: 'Hours between openings' }), {
    target: { value: '2' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));
  await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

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

  const edit = await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  await ctx.user.click(edit);

  const message = ctx.rendered.getByRole('textbox', { name: 'Opening message' });

  await ctx.user.type(message, '!');
  await ctx.user.type(message, '{Backspace}');
  await ctx.updateItems([{ ...item, message: 'Check the returns desk.' }]);
  await ctx.rendered.findByText('Check the returns desk.', { selector: 'p' });
  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Timing' }), 'once');

  fireEvent.change(ctx.rendered.getByLabelText('Date and time (UTC)'), {
    target: { value: '2032-04-21T10:00' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));
  await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  expect(ctx.edits).toStrictEqual([{ when: { at: Date.parse('2032-04-21T10:00:00Z') } }]);
});

test('it sends the start date for an hourly interval and keeps the saved recurrence choices', async () => {
  const schedule = {
    repeat: { frequency: 'hourly', byDay: ['tue'] },
    zone: 'America/Lima',
    catchUp: 'skip',
    hours: { from: '09:00', until: '16:00' },
  };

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

  const edit = await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  await ctx.user.click(edit);
  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Timing' }), 'repeat');

  const interval = ctx.rendered.getByRole('spinbutton', { name: 'Hours between openings' });

  await ctx.user.clear(interval);
  await ctx.user.type(interval, '2');

  fireEvent.change(ctx.rendered.getByLabelText('Start date (America/Lima)'), {
    target: { value: '2032-04-20' },
  });

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Save changes' }));
  await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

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
      when: { schedule: { repeat: { frequency: 'daily', at: ['23:00'] }, zone: 'America/Lima' } },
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
      when: { schedule: { repeat: { frequency: 'weekly', at: ['11:00'] }, zone: 'owner' } },
      state: 'scheduled',
      reason: null,
      nextAtMs: null,
    },
  ]);

  const edit = await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  await ctx.user.click(edit);

  const timing = ctx.rendered.getByRole('combobox', { name: 'Timing' });

  await ctx.user.selectOptions(timing, 'once');

  const warning = ctx.rendered.getByText('This replaces the repeat with one opening.');

  await ctx.user.selectOptions(timing, 'repeat');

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
    when: { schedule: { repeat: { frequency: 'daily', at: ['07:00'] }, zone: 'owner' } },
    state: 'scheduled',
    reason: null,
    nextAtMs: null,
  } as const;

  const older = { ...item, scheduleID: 'sch_2212', message: 'Record water levels.' };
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

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  fails = false;

  await user.click(retry);
  await rendered.findByText(older.message);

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
      when: { schedule: { repeat: { frequency: 'hourly' }, zone: 'owner' } },
      state: 'scheduled',
      reason: null,
      nextAtMs: Date.parse('2032-04-21T11:00:00Z'),
    },
  ]);

  const edit = await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  await ctx.user.click(edit);
  await ctx.user.selectOptions(ctx.rendered.getByRole('combobox', { name: 'Timing' }), 'repeat');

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
  await ctx.rendered.findByRole('button', { name: 'Edit schedule' });

  expect(ctx.edits).toStrictEqual([{ message: 'Open the gates. Lock up afterwards.' }]);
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
