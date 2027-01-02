import { expect, jest, onTestFinished, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { spendingModule } from './spending-module.ts';
import type { SpendingRead } from './types.ts';

function setupTest(read: Partial<SpendingRead> = {}, path = '/spending') {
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
    page: renderLivePages({ module: spendingModule, stub, path }),
  };
}

test('it shows what a paid tool cost in each period, and nothing to set', async () => {
  const ctx = setupTest();

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  expect({
    text: tool.textContent,
    fields: within(tool).queryAllByRole('textbox'),
  }).toStrictEqual({
    text: 'Web searchToday$1.25This week$1.25This month$14.10',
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

  expect(tool).toHaveTextContent(
    'Today$0.00This weekunknown1 charge without a priceThis monthat least $2.003 charges without a price',
  );
});

test('it says when no model has run this month', async () => {
  const ctx = setupTest();

  await expect(ctx.page.findByText('No model has run this month.')).resolves.toBeInTheDocument();
});

test('it shows the charges of a tool once you load a failed read again, and says when there are none', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('spending.list-charges', { kind: 'stopped', hasBegun: false });

  const open = await ctx.page.findByRole('link', { name: /^Web search, Today/u });

  await ctx.user.click(open);

  const alert = await ctx.page.findByRole('alert');

  const text = alert.textContent;

  ctx.stub.updateValue('spending.list-charges', { charges: [], isCut: false });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Try again' }));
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

  const open = await ctx.page.findByRole('link', { name: /^Web search, Today/u });

  await ctx.user.click(open);

  const heading = await ctx.page.findByRole('heading', {
    name: 'Charges for Web search',
    level: 1,
  });

  const items = await ctx.page.findAllByRole('listitem');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'This month' }));
  await ctx.page.findByText('Only the newest charges are here.');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'This week' }));
  await ctx.user.click(ctx.page.getByRole('link', { name: 'Spending' }));

  expect({
    items: items.map((item) => item.textContent),
    asked: ctx.stub.calls
      .filter((call) => call.operation === 'spending.list-charges')
      .map((call) => call.input),
    left: heading.textContent,
  }).toStrictEqual({
    items: [
      expect.stringMatching(/unknown price$/u),
      expect.stringMatching(/\$1\.00$/u),
      expect.stringMatching(/Credited back\$0\.25$/u),
    ],
    asked: [
      { tool: 'web.search', period: 'day' },
      { tool: 'web.search', period: 'month' },
      { tool: 'web.search', period: 'week' },
    ],
    left: 'Spending',
  });
});

test('it keeps the charges of the last period on screen until the next period arrives', async () => {
  const ctx = setupTest({}, '/spending?tool=web.search&period=day');

  ctx.stub.updateValue('spending.list-charges', {
    charges: [{ key: 'action-1', dollars: 0.25, atMs: 1_800_000_000_000, isCredited: false }],
    isCut: false,
  });

  const charge = await ctx.page.findByText('$0.25');

  const gate = ctx.stub.hold('spending.list-charges');

  ctx.stub.updateValue('spending.list-charges', { charges: [], isCut: false });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'This month' }));

  const list = ctx.page.getByRole('list', { name: 'Charges for Web search, newest first' });

  expect(charge).toBeVisible();
  expect(list).toHaveAttribute('aria-busy', 'true');

  gate.resolve();

  await ctx.page.findByText('No charges.');

  expect(charge).not.toBeInTheDocument();
});

test('it says that the charges are of an earlier period when the next period does not load', async () => {
  const ctx = setupTest({}, '/spending?tool=web.search&period=day');

  ctx.stub.updateValue('spending.list-charges', {
    charges: [{ key: 'action-1', dollars: 0.25, atMs: 1_800_000_000_000, isCredited: false }],
    isCut: false,
  });

  const charge = await ctx.page.findByText('$0.25');

  ctx.stub.updateResult('spending.list-charges', { kind: 'stopped', hasBegun: false });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'This month' }));

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent('The charges did not load. These are still the earlier results.');
  expect(charge).toBeVisible();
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

  expect(ctx.page.getByLabelText('All models at list prices')).toHaveTextContent(
    'Todayat least $0.501 request without a priceThis monthat least $5.201 request without a price',
  );

  expect(tables.map((table) => table.textContent)).toStrictEqual([
    'orchardModelTodayThis monthfern-4unknown1 request without a priceat least $3.201 request without a price',
    'shedModelTodayThis monthmoss$0.50$2.00',
  ]);
});

test('it shows each figure in the second currency too, with the date of the rate', async () => {
  const ctx = setupTest({
    shown: { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } },
  });

  const line = await ctx.page.findByText('This month');

  const rate = ctx.page.getByText(/On 3 November, 1 EUR was worth \$1\.084/u);

  expect([line.parentElement?.textContent, rate]).toStrictEqual([
    'This month$14.10about €13.01',
    expect.anything(),
  ]);
});

test('it shows dollars alone while the second currency has no rate yet', async () => {
  const ctx = setupTest({ shown: { currency: 'EUR', rate: null } });

  const line = await ctx.page.findByText('This month');

  expect([
    line.parentElement?.textContent,
    ctx.page.getByText(/no exchange rate for EUR yet/u),
  ]).toStrictEqual(['This month$14.10', expect.anything()]);
});

test('it shows the new day once midnight passes, in the open charges of a tool too', async () => {
  jest.useFakeTimers();

  onTestFinished(() => {
    jest.useRealTimers();
  });

  const ctx = setupTest({ dayEndsInMs: 60_000 });

  const open = await ctx.page.findByRole('link', { name: /^Web search, Today/u });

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

  await ctx.page.findByText('$0.00');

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

  const again = await ctx.page.findByRole('button', { name: 'Try again' });

  ctx.stub.release('spending.read');

  await ctx.user.click(again);

  const heading = await ctx.page.findByRole('heading', { name: 'Paid tools' });

  expect(heading).toBeInTheDocument();
});

test('it counts missing tool prices in each period and leaves an unknown total unconverted', async () => {
  const ctx = setupTest({
    shown: { currency: 'EUR', rate: { dollars: '1.25', date: '2026-11-03' } },
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 0, week: 0, month: 1 },
        unpriced: { day: 1, week: 1, month: 1 },
      },
      {
        tool: 'voice',
        label: 'Calls',
        used: { day: 0, week: 2, month: 3 },
        unpriced: { day: 0, week: 1, month: 1 },
      },
    ],
  });

  const total = await ctx.page.findByLabelText('All paid tools');

  expect(total).toHaveTextContent(
    'Todayunknown1 charge without a priceThis weekat least $2.00about €1.60 for the known part2 charges without a priceThis monthat least $4.00about €3.20 for the known part2 charges without a price',
  );
});

test('it says when there are no paid tools', async () => {
  const ctx = setupTest({ tools: [] });

  await expect(ctx.page.findByText('You have no paid tools.')).resolves.toBeInTheDocument();
});

test('it keeps Activity available while the charges load', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('spending.list-charges');

  const button = await ctx.page.findByRole('link', { name: /^Web search, Today/u });

  button.focus();

  await ctx.user.keyboard('{Enter}');

  const status = await ctx.page.findByRole('status');

  expect({
    loading: status.textContent,
    activity: ctx.page.getByRole('link', { name: 'Activity' }).getAttribute('href'),
    open: ctx.page.queryByRole('heading', { name: 'Paid tools' }),
  }).toStrictEqual({ loading: 'Loading the charges…', activity: '/activity', open: null });

  gate.resolve();
});

test('it adds microdollars before rounding tool totals and model estimates to cents', async () => {
  const ctx = setupTest({
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 0.000001, week: 0.000002, month: 0.000002 },
        unpriced: { day: 0, week: 0, month: 0 },
      },
      {
        tool: 'voice',
        label: 'Calls',
        used: { day: 0.009999, week: 0.024998, month: 0.024998 },
        unpriced: { day: 0, week: 0, month: 0 },
      },
    ],
    models: [
      {
        model: 'fern',
        provider: 'orchard',
        today: 0.000001,
        thisMonth: 0.000002,
        unpricedToday: 0,
        unpricedThisMonth: 0,
      },
      {
        model: 'moss',
        provider: 'grove',
        today: 0.009999,
        thisMonth: 0.024998,
        unpricedToday: 0,
        unpricedThisMonth: 0,
      },
    ],
  });

  const tools = await ctx.page.findByLabelText('All paid tools');

  const models = ctx.page.getByLabelText('All models at list prices');

  expect([tools.textContent, models.textContent]).toStrictEqual([
    'Today$0.01This week$0.03This month$0.03',
    'Today$0.01This month$0.03',
  ]);
});

test('it limits a sub-cent conversion to the known part of an incomplete total', async () => {
  const ctx = setupTest({
    shown: { currency: 'EUR', rate: { dollars: '1.25', date: '2026-11-03' } },
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 0.002, week: 0.002, month: 0.002 },
        unpriced: { day: 1, week: 1, month: 1 },
      },
    ],
  });

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  expect(tool).toHaveTextContent('at least $0.002under €0.01 for the known part');
});

test('it opens the weekly total for the selected tool as a separate page', async () => {
  const ctx = setupTest({
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        used: { day: 1, week: 2, month: 3 },
        unpriced: { day: 0, week: 0, month: 0 },
      },
      {
        tool: 'voice',
        label: 'Calls',
        used: { day: 0, week: 0, month: 0 },
        unpriced: { day: 0, week: 1, month: 1 },
      },
    ],
  });

  const link = await ctx.page.findByRole('link', { name: /^Calls, This week, unknown/u });

  await ctx.user.click(link);
  await ctx.page.findByText('No charges.');

  expect(ctx.page.queryByRole('heading', { name: 'Paid tools' })).toBeNull();
  expect(ctx.stub.calls.at(-1)?.input).toStrictEqual({ tool: 'voice', period: 'week' });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Today' }));
  await ctx.page.findByText('$0.00');
  await ctx.user.click(ctx.page.getByRole('link', { name: 'Spending' }));

  await waitFor(() => {
    expect(ctx.page.getByRole('link', { name: /^Calls, This week/u })).toHaveFocus();
  });
});

test('it never reads charges for an unavailable tool from a deep link', async () => {
  const ctx = setupTest({}, '/spending?tool=absent&period=month');

  await ctx.page.findByText('This tool isn’t in the spending report.');

  expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual(['spending.read']);
});
