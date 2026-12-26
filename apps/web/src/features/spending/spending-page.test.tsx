import { expect, jest, onTestFinished, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { SpendingPage } from './spending-page.tsx';
import type { SpendingRead } from './types.ts';

function setupTest(read: Partial<SpendingRead> = {}) {
  const spending: SpendingRead = {
    day: '2026-11-04',
    dayEndsInMs: 50_400_000,
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 1.25, week: 1.25, month: 14.1 },
        unpriced: { day: 0, week: 0, month: 0 },
      },
    ],
    models: [],
    shown: null,
    issues: [],
    ...read,
  };

  const stub = buildStubNixie({
    'spending.read': spending,
    'spending.list-charges': { charges: [], isCut: false },
  });

  return {
    stub,
    user: userEvent.setup(),
    page: renderWithRouter(<SpendingPage />, { nixie: stub.nixie }),
  };
}

test('it shows what a paid tool cost in each period, and nothing to set', async () => {
  const ctx = setupTest();

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  expect({
    text: tool.textContent,
    fields: within(tool).queryAllByRole('textbox'),
  }).toStrictEqual({
    text: 'Web searchToday: $1.25This week: $1.25This month: $14.10Show the charges',
    fields: [],
  });
});

test('it says how much of the cost of a tool it knows', async () => {
  const ctx = setupTest({
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 0, week: 0, month: 2 },
        unpriced: { day: 0, week: 1, month: 3 },
      },
    ],
  });

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  expect(tool).toHaveTextContent('Today: $0.00This week: unknownThis month: at least $2.00');
});

test('it says when no model has run this month', async () => {
  const ctx = setupTest();

  await expect(ctx.page.findByText('No model has run this month.')).resolves.toBeInTheDocument();
});

test('it shows the charges of a tool once you load a failed read again, and says when there are none', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('spending.list-charges', { kind: 'stopped', hasBegun: false });

  const open = await ctx.page.findByRole('button', { name: 'Show the charges' });

  await ctx.user.click(open);

  const alert = await ctx.page.findByRole('alert');

  const text = alert.textContent;

  ctx.stub.updateValue('spending.list-charges', { charges: [], isCut: false });

  await ctx.user.click(within(alert).getByRole('button', { name: 'Load them again' }));
  await ctx.page.findByText('No charges.');

  expect({ text, after: ctx.page.queryByRole('alert') }).toStrictEqual({
    text: expect.stringMatching(/^The charges did not load\. nixie is stopping/u),
    after: null,
  });
});

test('it opens the charges of a tool, for each period you press, and closes them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('spending.list-charges', {
    charges: [
      { key: 'action-1', dollars: 0.25, atMs: 1_800_000_000_000, isCredited: true },
      { key: 'action-2', dollars: 1, atMs: 1_800_000_060_000, isCredited: false },
      { key: 'action-3', dollars: null, atMs: 1_800_000_120_000, isCredited: false },
    ],
    isCut: true,
  });

  const open = await ctx.page.findByRole('button', { name: 'Show the charges' });

  await ctx.user.click(open);

  const charges = await ctx.page.findByRole('region', { name: 'Charges of Web search' });
  const items = await within(charges).findAllByRole('listitem');

  await ctx.user.click(within(charges).getByRole('button', { name: 'This month' }));

  await within(charges).findByText('Only the newest charges are here.');

  await ctx.user.click(within(charges).getByRole('button', { name: 'This week' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Hide the charges' }));

  expect({
    items: items.map((item) => item.textContent),
    asked: ctx.stub.calls
      .filter((call) => call.operation === 'spending.list-charges')
      .map((call) => call.input),
    left: ctx.page.queryByRole('region', { name: 'Charges of Web search' }),
  }).toStrictEqual({
    items: [
      expect.stringMatching(/: \$0\.25, given back$/u),
      expect.stringMatching(/: \$1\.00$/u),
      expect.stringMatching(/: unknown price$/u),
    ],
    asked: [
      { tool: 'web.search', period: 'day' },
      { tool: 'web.search', period: 'month' },
      { tool: 'web.search', period: 'week' },
    ],
    left: null,
  });
});

test('it shows each model under its provider, and says how much of a cost it knows', async () => {
  const ctx = setupTest({
    models: [
      {
        provider: 'orchard',
        model: 'fern-4',
        today: 0,
        thisMonth: 3.2,
        unpricedToday: 1,
        unpricedThisMonth: 1,
      },
      {
        provider: 'shed',
        model: 'moss',
        today: 0.5,
        thisMonth: 2,
        unpricedToday: 0,
        unpricedThisMonth: 0,
      },
    ],
  });

  const tables = await ctx.page.findAllByRole('table');

  expect(tables.map((table) => table.textContent)).toStrictEqual([
    'orchardModelTodayThis monthfern-4unknownat least $3.20',
    'shedModelTodayThis monthmoss$0.50$2.00',
  ]);
});

test('it shows each figure in the second currency too, with the date of the rate', async () => {
  const ctx = setupTest({
    shown: { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } },
  });

  const line = await ctx.page.findByText(/^This month:/u);

  const rate = ctx.page.getByText('Amounts in EUR are at the rate of 3 November.');

  expect([line.textContent, rate]).toStrictEqual([
    'This month: $14.10, about €13.01',
    expect.anything(),
  ]);
});

test('it shows dollars alone while the second currency has no rate yet', async () => {
  const ctx = setupTest({ shown: { currency: 'EUR', rate: null } });

  const line = await ctx.page.findByText(/^This month:/u);

  expect([line.textContent, ctx.page.queryByText(/at the rate of/u)]).toStrictEqual([
    'This month: $14.10',
    null,
  ]);
});

test('it shows the new day once midnight passes, in the open charges of a tool too', async () => {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const ctx = setupTest({ dayEndsInMs: 60_000 });

  const open = await ctx.page.findByRole('button', { name: 'Show the charges' });

  fireEvent.click(open);

  await ctx.page.findByText('No charges.');

  const readDays = () => ctx.stub.calls.map((call) => call.operation);
  const before = readDays();

  ctx.stub.updateValue('spending.read', {
    day: '2026-11-05',
    dayEndsInMs: 86_399_000,
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 0, week: 1.25, month: 14.1 },
        unpriced: { day: 0, week: 0, month: 0 },
      },
    ],
    models: [],
    shown: null,
    issues: [],
  });

  act(() => {
    jest.advanceTimersByTime(59_000);
  });

  const atMidnight = readDays();

  act(() => {
    jest.advanceTimersByTime(3000);
  });

  await ctx.page.findByText(/^Today: \$0\.00/u);

  await waitFor(() => {
    expect({ before, atMidnight, after: readDays() }).toStrictEqual({
      before: ['spending.read', 'spending.list-charges'],
      atMidnight: ['spending.read', 'spending.list-charges'],
      after: ['spending.read', 'spending.list-charges', 'spending.read', 'spending.list-charges'],
    });
  });
});

test("it warns when nixie can't read every charge", async () => {
  const ctx = setupTest({ issues: ["nixie can't read every charge."] });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent("nixie can't read every charge.");
});

test('it loads again when you press the button after a failed read', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('spending.read');

  gate.reject(new Error('gone'));

  const again = await ctx.page.findByRole('button', { name: 'Load it again' });

  ctx.stub.release('spending.read');

  await ctx.user.click(again);

  const heading = await ctx.page.findByRole('heading', { name: 'Paid tools' });

  expect(heading).toBeInTheDocument();
});
