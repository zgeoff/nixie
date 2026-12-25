import { expect, test } from 'bun:test';
import type { OutputOf } from '@heynixie/contract';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DAMAGED_MAY_LEAVE_QUOTES_TEXT } from '../../system/forget/constants.ts';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import type { WebModule } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { remindersModule } from './reminders-module.ts';
import { RemindersPage } from './reminders-page.tsx';

type Reminder = OutputOf<'reminders.list'>['reminders'][number];

function setupTest(
  reminders: readonly Reminder[],
  otherModules: readonly WebModule<string>[] = [],
) {
  const stub = buildStubNixie({
    'reminders.list': { reminders, next: null },
    'reminders.cancel': { reminderID: 'reminder-1' },
    'reminders.forget': { kind: 'forgotten' },
  });

  return {
    stub,
    user: userEvent.setup(),
    changes: () => stub.calls.filter((call) => call.clientActionID !== undefined),
    rendered: renderWithRouter(<RemindersPage />, {
      nixie: stub.nixie,
      modules: [remindersModule, ...otherModules],
    }),
  };
}

test('it shows a repeat with its name, its note as plain text, its time in words, its next time and when it last came', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Tomatoes',
      note: 'Water the **tomatoes**.',
      timing: 'every Friday at 08:00 (Europe/Lisbon)',
      state: 'scheduled',
      nextAtMs: Date.parse('2027-03-12T08:00:00.000Z'),
      cameAtMs: [Date.parse('2027-03-05T08:00:07.000Z')],
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Tomatoes' });

  expect(row).toHaveTextContent(
    /Water the \*\*tomatoes\*\*\..*every Friday at 08:00 \(Europe\/Lisbon\) · next at .*Last came:/u,
  );

  expect([...row.querySelectorAll('time')].map((time) => time.dateTime)).toStrictEqual([
    '2027-03-12T08:00:00.000Z',
    '2027-03-05T08:00:07.000Z',
  ]);
});

test('it cancels a reminder at the first press, with no second question', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Tomatoes',
      note: 'Water the tomatoes.',
      timing: 'every Friday at 08:00 (Europe/Lisbon)',
      state: 'scheduled',
      nextAtMs: Date.parse('2027-03-12T08:00:00.000Z'),
      cameAtMs: [],
    },
  ]);

  const cancel = await ctx.rendered.findByRole('button', { name: 'Cancel' });

  ctx.stub.updateValue('reminders.list', { reminders: [], next: null });

  await ctx.user.click(cancel);
  await ctx.rendered.findByText('No reminder waits.');

  expect({ changes: ctx.changes(), rows: ctx.rendered.queryAllByRole('listitem') }).toStrictEqual({
    changes: [
      {
        operation: 'reminders.cancel',
        input: { reminderID: 'reminder-1' },
        clientActionID: expect.any(String),
      },
    ],
    rows: [],
  });
});

test('it says that a cancel failed, and keeps the reminder with its button', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Tomatoes',
      note: 'Water the tomatoes.',
      timing: 'once on Fri 12 Mar 2027 at 08:00 (Europe/Lisbon)',
      state: 'scheduled',
      nextAtMs: Date.parse('2027-03-12T08:00:00.000Z'),
      cameAtMs: [],
    },
  ]);

  ctx.stub.updateResult('reminders.cancel', {
    kind: 'invalid',
    issues: [{ path: ['reminderID'], message: 'This reminder already came.' }],
  });

  const cancel = await ctx.rendered.findByRole('button', { name: 'Cancel' });

  await ctx.user.click(cancel);

  const alert = await ctx.rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The reminder did not cancel.');
  expect(ctx.rendered.getByRole('button', { name: 'Cancel' })).toBeEnabled();
});

test('it says that a one-time reminder came, and offers only to forget it', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Kiln',
      note: 'Open the kiln.',
      timing: 'once on Fri 5 Mar 2027 at 08:00 (Europe/Lisbon)',
      state: 'delivered',
      nextAtMs: null,
      cameAtMs: [Date.parse('2027-03-05T08:00:07.000Z')],
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Kiln' });

  expect(row).toHaveTextContent(/once on Fri 5 Mar 2027 at 08:00 \(Europe\/Lisbon\) · came at/u);

  expect(
    within(row)
      .getAllByRole('button')
      .map((button) => button.textContent),
  ).toStrictEqual(['Forget']);
});

test('it shows every time that a repeat came, once it was changed to come once and came', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Kiln',
      note: 'Open the kiln.',
      timing: 'once on Fri 5 Mar 2027 at 08:00 (Europe/Lisbon)',
      state: 'delivered',
      nextAtMs: null,
      cameAtMs: [
        Date.parse('2027-03-03T08:00:07.000Z'),
        Date.parse('2027-03-04T08:00:07.000Z'),
        Date.parse('2027-03-05T08:00:07.000Z'),
      ],
    },
  ]);

  const row = await ctx.rendered.findByRole('listitem', { name: 'Kiln' });

  const last = within(row).getByText(/Last came:/u);

  expect([...last.querySelectorAll('time')].map((time) => time.dateTime)).toStrictEqual([
    '2027-03-03T08:00:07.000Z',
    '2027-03-04T08:00:07.000Z',
    '2027-03-05T08:00:07.000Z',
  ]);
});

test('it forgets a reminder on the second press, and says when the forget may have left a quote', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Kiln',
      note: 'Open the kiln.',
      timing: 'once on Fri 5 Mar 2027 at 08:00 (Europe/Lisbon)',
      state: 'delivered',
      nextAtMs: null,
      cameAtMs: [Date.parse('2027-03-05T08:00:07.000Z')],
    },
  ]);

  ctx.stub.updateValue('reminders.forget', { kind: 'forgotten', mayLeaveQuotes: true });

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const confirm = ctx.rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  const before = ctx.changes();

  await ctx.user.click(confirm);

  const status = await ctx.rendered.findByRole('status');

  expect(status).toHaveTextContent(DAMAGED_MAY_LEAVE_QUOTES_TEXT);

  expect({ before, after: ctx.changes() }).toStrictEqual({
    before: [],
    after: [
      {
        operation: 'reminders.forget',
        input: { reminderID: 'reminder-1' },
        clientActionID: expect.any(String),
      },
    ],
  });
});

test("it shows each module's line once a reminder is forgotten, and not before", async () => {
  const ctx = setupTest(
    [
      {
        reminderID: 'reminder-1',
        name: 'Kiln',
        note: 'Open the kiln.',
        timing: 'once on Fri 5 Mar 2027 at 08:00 (Europe/Lisbon)',
        state: 'delivered',
        nextAtMs: null,
        cameAtMs: [Date.parse('2027-03-05T08:00:07.000Z')],
      },
    ],
    [{ name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> }],
  );

  const ask = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(ask);

  const forget = ctx.rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = ctx.rendered.queryByText('The shed keeps a copy for a week.');

  await ctx.user.click(forget);

  const line = await ctx.rendered.findByText('The shed keeps a copy for a week.');

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it keeps a reminder when you close the question of a forget', async () => {
  const ctx = setupTest([
    {
      reminderID: 'reminder-1',
      name: 'Kiln',
      note: 'Open the kiln.',
      timing: 'once on Fri 5 Mar 2027 at 08:00 (Europe/Lisbon)',
      state: 'delivered',
      nextAtMs: null,
      cameAtMs: [Date.parse('2027-03-05T08:00:07.000Z')],
    },
  ]);

  const forget = await ctx.rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Keep' }));

  expect({
    changes: ctx.changes(),
    question: ctx.rendered.queryByRole('group', { name: 'Forget this reminder' }),
  }).toStrictEqual({ changes: [], question: null });
});

test('it loads the reminders again when you ask after a failed read', async () => {
  const ctx = setupTest([]);

  ctx.stub.updateResult('reminders.list', { kind: 'invalid', issues: [] });

  const again = await ctx.rendered.findByRole('button', { name: 'Load them again' });

  ctx.stub.updateValue('reminders.list', { reminders: [], next: null });

  await ctx.user.click(again);

  await expect(ctx.rendered.findByText('No reminder waits.')).resolves.toBeVisible();
});

test('it offers no press that acts on an old list while the page catches up', async () => {
  const stub = buildStubNixie({
    'reminders.list': {
      reminders: [
        {
          reminderID: 'reminder-1',
          name: 'Kiln',
          note: 'Open the kiln.',
          timing: 'once on Fri 12 Mar 2027 at 08:00 (Europe/Lisbon)',
          state: 'scheduled',
          nextAtMs: Date.parse('2027-03-12T08:00:00.000Z'),
          cameAtMs: [],
        },
      ],
      next: null,
    },
  });

  const rendered = renderWithRouter(
    <CatchUpContext value={{ late: ['reminders.list'], addWait: () => () => {}, isWaiting: true }}>
      <RemindersPage />
    </CatchUpContext>,
    { nixie: stub.nixie, modules: [remindersModule] },
  );

  await rendered.findByRole('listitem', { name: 'Kiln' });

  expect(rendered.getAllByRole('button')).toSatisfyAll(
    (button: HTMLButtonElement) => button.disabled,
  );
});
