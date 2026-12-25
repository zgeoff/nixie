import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { WebModule } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { SpendingPage } from './spending-page.tsx';
import type { SpendingRead } from './types.ts';

function setupTest(read: Partial<SpendingRead> = {}, modules: readonly WebModule<string>[] = []) {
  const spending: SpendingRead = {
    day: '2026-11-04',
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        allowances: { day: 5, week: null, month: 50 },
        used: { day: 1.25, week: 1.25, month: 14.1 },
        full: null,
      },
    ],
    models: [],
    shown: null,
    lostThrough: null,
    issues: [],
    ...read,
  };

  const stub = buildStubNixie({
    'spending.read': spending,
    'spending.set-allowance': null,
    'spending.show-in': null,
    'spending.list-charges': { charges: [], isCut: false },
  });

  return {
    stub,
    spending,
    user: userEvent.setup(),
    page: renderWithRouter(<SpendingPage />, { nixie: stub.nixie, modules }),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it shows what a paid tool used of each allowance', async () => {
  const ctx = setupTest();

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  const lines = within(tool)
    .getAllByRole('form')
    .map((form) => form.querySelector('p')?.textContent);

  const bars = within(tool)
    .getAllByRole('meter')
    .map((bar) => bar.getAttribute('aria-label'));

  expect({ lines, bars }).toStrictEqual({
    lines: ['Today: $1.25 of $5.00', 'This week: $1.25, no limit', 'This month: $14.10 of $50.00'],
    bars: ['Web search, today', 'Web search, this month'],
  });
});

test('it saves the allowance you type, and shows what nixie then answers', async () => {
  const ctx = setupTest();

  const form = await ctx.page.findByRole('form', { name: 'Web search, a day' });

  const field = within(form).getByLabelText('Dollars a day');

  await ctx.user.clear(field);
  await ctx.user.type(field, '$7.50');

  ctx.stub.updateValue('spending.read', {
    ...ctx.spending,
    tools: ctx.spending.tools.map((tool) => ({
      ...tool,
      allowances: { ...tool.allowances, day: 7.5 },
    })),
  });

  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));
  await ctx.page.findByText('Today: $1.25 of $7.50');

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'spending.set-allowance',
      input: { tool: 'web.search', period: 'day', dollars: 7.5 },
    },
  ]);
});

test('it takes the limit off when you press No limit', async () => {
  const ctx = setupTest();

  const form = await ctx.page.findByRole('form', { name: 'Web search, a month' });

  await ctx.user.click(within(form).getByRole('button', { name: 'No limit' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'spending.set-allowance',
      input: { tool: 'web.search', period: 'month', dollars: null },
    },
  ]);
});

test('it sends nothing for a text that is no amount, and says what to write', async () => {
  const ctx = setupTest();

  const form = await ctx.page.findByRole('form', { name: 'Web search, a week' });

  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  const alert = within(form).getByRole('alert');

  expect([alert.textContent, ctx.readPresses()]).toStrictEqual([
    'Write an amount in dollars, such as 12.50. 0 turns the tool off.',
    [],
  ]);
});

test('it says so when nixie does not take the change', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('spending.set-allowance', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  const form = await ctx.page.findByRole('form', { name: 'Web search, a day' });

  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  const alert = await within(form).findByRole('alert');

  expect(alert).toHaveTextContent(/^The allowance was not changed\./u);
});

test('it says when a tool that has none left works again', async () => {
  const ctx = setupTest({
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        allowances: { day: 1, week: null, month: null },
        used: { day: 1, week: 1, month: 1 },
        full: { period: 'day', resetsOn: '2026-11-05', isAfterLoss: false },
      },
    ],
  });

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  expect(tool).toHaveTextContent("It has used today's allowance. It works again on 5 November.");
});

test('it opens the charges of a tool, for each period you press, and closes them', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('spending.list-charges', {
    charges: [
      { key: 'action-1', dollars: 0.25, atMs: 1_800_000_000_000, isCredited: true },
      { key: 'action-2', dollars: 1, atMs: 1_800_000_060_000, isCredited: false },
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
    items: [expect.stringMatching(/: \$0\.25, given back$/u), expect.stringMatching(/: \$1\.00$/u)],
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
    'orchardModelTodayThis monthfern-4cost not knownat least $3.20',
    'shedModelTodayThis monthmoss$0.50$2.00',
  ]);
});

test('it names each provider as the module that knows them does', async () => {
  const cost = { model: 'moss', today: 0, thisMonth: 2, unpricedToday: 0, unpricedThisMonth: 0 };

  const ctx = setupTest({ models: [{ ...cost, provider: 'shed' }] }, [
    { name: 'garden', readProviderNames: () => Promise.resolve(new Map([['shed', 'The shed']])) },
  ]);

  const table = await ctx.page.findByRole('table', { name: 'The shed' });

  expect(table).toBeVisible();
});

test('it leaves the second currency out in an app that keeps no rates', async () => {
  const ctx = setupTest();

  await ctx.page.findByRole('heading', { name: 'Models' });

  expect(ctx.page.queryByRole('heading', { name: 'Also show in' })).toBeNull();
});

test('it shows each figure in the second currency too, with the date of the rate', async () => {
  const ctx = setupTest({
    shown: { currency: 'EUR', rate: { dollars: '1.084', date: '2026-11-03' } },
  });

  const line = await ctx.page.findByText(/^This month:/u);

  const section = ctx.page.getByRole('region', { name: 'Also show in' });

  expect([line.textContent, section.textContent]).toStrictEqual([
    'This month: $14.10, about €13.01 of $50.00, about €46.13',
    expect.stringContaining('At the rate of 3 November.'),
  ]);
});

test('it sets the second currency, and goes back to dollars alone', async () => {
  const ctx = setupTest({ shown: { currency: 'NZD', rate: null } });

  const field = await ctx.page.findByLabelText('Currency');

  const section = within(ctx.page.getByRole('region', { name: 'Also show in' }));

  section.getByText('There is no rate for NZD, so figures show in dollars alone.');

  await ctx.user.clear(field);
  await ctx.user.type(field, 'e1');
  await ctx.user.click(section.getByRole('button', { name: 'Save' }));

  const refused = section.getByRole('alert').textContent;

  await ctx.user.clear(field);
  await ctx.user.type(field, 'eur');
  await ctx.user.click(section.getByRole('button', { name: 'Save' }));
  await ctx.user.click(section.getByRole('button', { name: 'Dollars alone' }));

  expect({ refused, presses: ctx.readPresses() }).toStrictEqual({
    refused: "Write a currency's three letters, such as EUR.",
    presses: [
      { operation: 'spending.show-in', input: { currency: 'EUR' } },
      { operation: 'spending.show-in', input: { currency: null } },
    ],
  });
});

test('it says what to do when one use costs more than an allowance', async () => {
  const ctx = setupTest();

  const tools = await ctx.page.findByRole('region', { name: 'Paid tools' });

  expect(tools).toHaveTextContent(
    'When one use costs more than an allowance, only raising it helps.',
  );
});

test("it warns that the other allowances go back to the app's own before you save one, and then shows each new number", async () => {
  const warning =
    "nixie can't read the allowances you set. All the others then go back to the amounts this app came with, which you see here.";

  const tool = { used: { day: 0, week: 0, month: 0 }, full: null };

  const drawing = {
    ...tool,
    tool: 'images.draw',
    label: 'Drawing',
    allowances: { day: 2, week: null, month: null },
  };

  const search = { ...tool, tool: 'web.search', label: 'Web search' };

  const ctx = setupTest({
    tools: [{ ...search, allowances: { day: 5, week: null, month: null } }, drawing],
    issues: [warning],
  });

  const form = await ctx.page.findByRole('form', { name: 'Web search, a day' });

  const before = {
    alert: ctx.page.getByRole('alert').textContent,
    presses: ctx.readPresses(),
    drawing: ctx.page.getByRole('listitem', { name: 'Drawing' }).textContent,
  };

  ctx.stub.updateValue('spending.read', {
    ...ctx.spending,
    tools: [{ ...search, allowances: { day: 3, week: null, month: null } }, drawing],
    issues: [],
  });

  const field = within(form).getByLabelText('Dollars a day');

  await ctx.user.clear(field);
  await ctx.user.type(field, '3');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));
  await ctx.page.findByText('Today: $0.00 of $3.00');

  expect({
    before,
    after: {
      alert: ctx.page.queryByRole('alert'),
      drawing: ctx.page.getByRole('listitem', { name: 'Drawing' }).textContent,
    },
  }).toStrictEqual({
    before: {
      alert: warning,
      presses: [],
      drawing: expect.stringContaining('Today: $0.00 of $2.00'),
    },
    after: { alert: null, drawing: expect.stringContaining('Today: $0.00 of $2.00') },
  });
});

test('it says what a lost charge waits for, and that No limit for the month ends the longest wait', async () => {
  const ctx = setupTest({
    lostThrough: '2026-11-07',
    tools: [
      {
        tool: 'web.search',
        label: 'Web search',
        allowances: { day: 5, week: null, month: 50 },
        used: { day: 0, week: 0, month: 0 },
        full: { period: 'month', resetsOn: '2026-12-01', isAfterLoss: true },
      },
    ],
  });

  const tool = await ctx.page.findByRole('listitem', { name: 'Web search' });

  const form = within(tool).getByRole('form', { name: 'Web search, a month' });

  await ctx.user.click(within(form).getByRole('button', { name: 'No limit' }));

  expect({
    alert: ctx.page.getByRole('alert').textContent,
    line: within(tool).getByText(/^This tool waits/u).textContent,
    presses: ctx.readPresses(),
  }).toStrictEqual({
    alert:
      "nixie can't read every charge up to 7 November. Each allowance starts again with the first new day, week or month after that.",
    line: "This tool waits for a new month, because nixie can't read every charge. It works again on 1 December. To use it sooner, choose No limit for the month. It may then still wait for a new day.",
    presses: [
      {
        operation: 'spending.set-allowance',
        input: { tool: 'web.search', period: 'month', dollars: null },
      },
    ],
  });
});

test('it says what nixie can not read, and why paid tools wait', async () => {
  const ctx = setupTest({ issues: ["nixie can't read every charge, so every paid tool waits."] });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent("nixie can't read every charge, so every paid tool waits.");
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
