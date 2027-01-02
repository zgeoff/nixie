import { expect, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { RulesPage } from './rules-page.tsx';
import { buildMockListedMandate } from './test-utils/build-mock-listed-mandate.ts';
import { buildMockListedRule } from './test-utils/build-mock-listed-rule.ts';

function setupTest() {
  const stub = buildStubNixie({
    'rules.list': [],
    'rules.list-standing': { mandates: [], rules: [] },
  });

  return {
    ...stub,
    user: userEvent.setup(),
    renderPage: () =>
      renderWithRouter(<RulesPage />, {
        modules: [
          {
            name: 'garden',
            readZone: () => Promise.resolve('Europe/London'),
            subjects: {
              types: ['garden.bed'],
              name: () => Promise.resolve('the bed “Bed 1”'),
            },
          },
        ],
        nixie: stub.nixie,
      }),
  };
}

test('it orders standing rules by displayed name and keeps limits with the individual effects', async () => {
  const ctx = setupTest();

  const effects = [
    'garden.add',
    'garden.move',
    'notes.write',
    'notes.rename',
    'notes.read',
    'notes.open',
  ];

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      rule: 'z',
      body: { name: 'Zinnia', ruling: 'allow', effects, impact: { destinations: 'none' } },
      words: {
        words:
          '**Allow** `garden.add`, `garden.move`, `notes.write`, `notes.rename`, `notes.read` or `notes.open` when it reaches no place outside nixie, except when it changes data.',
      },
    }),
    buildMockListedRule({ rule: 'a', body: { name: 'Aster', ruling: 'ask' } }),
  ]);

  const page = ctx.renderPage();

  const full = await page.findByText('Full rule');

  expect(
    within(page.getByRole('list', { name: 'Rules' }))
      .getAllByRole('link')
      .map((link) => link.textContent),
  ).toStrictEqual(['Aster', 'Zinnia']);

  await ctx.user.click(full);

  const scope = within(page.getByRole('listitem', { name: 'Zinnia' }));

  expect(
    scope.getByText(/when it reaches no place outside nixie, except when it changes data/u),
  ).toBeVisible();

  expect(scope.getByRole('list', { name: 'garden' })).toHaveTextContent('garden.addgarden.move');
  expect(scope.getByRole('list', { name: 'notes' })).toHaveTextContent('notes.write');
  expect(scope.queryByText('garden.*')).toBeNull();
});

test('it lets you dismiss a new mandate with Escape before changing any permission', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const start = await page.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(start);

  const dialog = await page.findByRole('dialog', { name: 'Start a mandate' });

  expect(within(dialog).getByLabelText('Title')).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(start).toHaveFocus();
  expect(ctx.calls.filter((call) => call.operation === 'rules.propose-mandate')).toHaveLength(0);
});

test('it finds a standing rule by its words and clears the filter', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [buildMockListedRule()]);

  const rendered = ctx.renderPage();

  await rendered.findByRole('link', { name: 'seed orders' });

  const search = rendered.getByRole('searchbox', { name: 'Search standing rules' });

  await ctx.user.type(search, 'WALLET');

  expect(rendered.getByRole('link', { name: 'seed orders' })).toBeInTheDocument();

  await ctx.user.type(search, '.refund');

  expect(rendered.queryByRole('link', { name: 'seed orders' })).toBeNull();
  expect(rendered.getByText('No standing rules match your search.')).toBeInTheDocument();

  await ctx.user.click(rendered.getByRole('button', { name: 'Clear the search' }));

  expect(rendered.getByRole('link', { name: 'seed orders' })).toBeInTheDocument();
});

test('it names each thing that the words of a rule hold, and keeps the ID of one that no feature names', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      body: {
        name: 'spring watering',
        ruling: 'allow',
        subjects: [
          { type: 'garden.bed', id: 'bed-1' },
          { type: 'desk.account', id: 'acc-1' },
        ],
      },
      words: { words: '**Allow** when its cause is `garden.bed bed-1` or `desk.account acc-1`.' },
    }),
  ]);

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'spring watering' });

  await waitFor(() => {
    expect(row.textContent).toBe(
      'spring wateringAllowsAllow when its cause is the bed “Bed 1” or desk.account acc-1.',
    );
  });
});

test('it lists each rule in words, with its problems', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({ issues: ['No operation has the effect wallet.pya.'] }),
  ]);

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'seed orders' });

  expect(row.textContent).toBe(
    'seed ordersAsks you firstAsk before wallet.pay.!No operation has the effect wallet.pya.',
  );
});

test.each([
  ['an ask that reached its end', 'ask', 1_799_999_999_000, 1],
  ['a deny that reached its end', 'deny', 1_799_999_999_000, 1],
  ['an allow that reached its end', 'allow', 1_799_999_999_000, 0],
  ['an ask that ends later', 'ask', 1_800_000_001_000, 0],
] as const)('it says whether nixie may do more after %s', async (_name, ruling, endsAtMs, told) => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({ body: { name: 'seed orders', ruling, expiresAtMs: endsAtMs } }),
  ]);

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'seed orders' });

  expect(within(row).queryAllByText(/nixie may do more/u)).toHaveLength(told);
});

test("it labels a note that nixie wrote as nixie's note", async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      words: {
        words: 'Allow mail.send.',
        condition: { note: 'By day.', noteBy: 'nixie', words: 'it is day', cel: 'true' },
      },
    }),
  ]);

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'seed orders' });

  expect(row.textContent).toContain("nixie's note: By day.");
});

test("it shows a condition's note as yours, its words, and the expression behind a control", async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      words: {
        words: 'Allow mail.send.',
        condition: {
          note: 'Mail can go out in the working day.',
          noteBy: 'you',
          words: '`args.count` is less than 17',
          cel: 'args.count < 17',
        },
      },
    }),
  ]);

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'seed orders' });

  const control = within(row).getByText('Show the expression');

  expect({
    text: row.textContent,
    argument: within(row).getByText('args.count').tagName,
    control: control.closest('summary')?.tagName,
    isOpen: control.closest('details')?.open,
  }).toStrictEqual({
    text: expect.stringContaining(
      'Your note: Mail can go out in the working day.Only when args.count is less than 17Show the expressionargs.count < 17',
    ),
    argument: 'CODE',
    control: 'SUMMARY',
    isOpen: false,
  });
});

test('it distinguishes an empty standing list from the rules in an active mandate', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-standing', { mandates: [buildMockListedMandate({})], rules: [] });
  ctx.updateValue('rules.list', [buildMockListedRule({ mandateID: 'man_4k2' })]);

  const rendered = ctx.renderPage();

  await rendered.findByText('Garden invites today');

  expect(rendered.getByText('No active standing rules.')).toBeInTheDocument();
});

test('it puts the rules of a mandate under the mandate, and a rule of one it does not list in the list', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-standing', { mandates: [buildMockListedMandate({})], rules: [] });

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      rule: 'rul_1',
      mandateID: 'man_4k2',
      body: { name: 'mandate rule', ruling: 'allow' },
    }),
    buildMockListedRule({
      rule: 'rul_2',
      mandateID: 'man_old',
      body: { name: 'an older one', ruling: 'allow' },
    }),
  ]);

  const rendered = ctx.renderPage();

  const mandate = await rendered.findByRole('listitem', { name: 'Garden invites today' });

  const rules = rendered.getByRole('list', { name: 'Rules' });

  expect({
    mandate: within(mandate)
      .getAllByRole('link')
      .map((link) => link.textContent),
    rules: within(rules)
      .getAllByRole('link')
      .map((link) => link.textContent),
  }).toStrictEqual({ mandate: ['mandate rule'], rules: ['an older one'] });
});

test('it says once, as a local date, when the rule of a mandate ends', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-standing', { mandates: [buildMockListedMandate({})], rules: [] });

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      mandateID: 'man_4k2',
      body: { name: 'mandate rule', ruling: 'allow', expiresAtMs: 1_800_003_600_000 },
      words: { words: '**Allow** `garden.add`, until 2027-01-15T09:00:00+00:00.' },
    }),
  ]);

  const rendered = ctx.renderPage();

  const rule = await rendered.findByRole('listitem', { name: 'mandate rule' });

  expect(rule).not.toHaveTextContent('2027-01-15T');
  expect(rule.textContent.match(/\b(?:Ends|until)\b/gu)).toStrictEqual(['Ends']);
});

test('it ends a mandate in force with End now', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-standing', { mandates: [buildMockListedMandate({})], rules: [] });
  ctx.updateValue('rules.end-mandate', { retired: ['rul_1'], kept: ['rul_2'] });

  const rendered = ctx.renderPage();

  const menu = await rendered.findByRole('button', { name: 'Actions for Garden invites today' });

  await ctx.user.click(menu);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'End now' }));

  expect(rendered.getByRole('button', { name: 'Keep' })).toHaveFocus();
  expect(ctx.calls.filter((call) => call.operation === 'rules.end-mandate')).toHaveLength(0);

  const button = rendered.getByRole('button', { name: 'End mandate' });

  ctx.updateValue('rules.list-standing', { mandates: [], rules: [] });

  await ctx.user.click(button);
  await rendered.findByText('No mandate is in force.');

  expect(rendered.getByRole('alert')).toHaveTextContent('rul_2');

  expect(
    ctx.calls.filter((call) => call.operation === 'rules.end-mandate').map((call) => call.input),
  ).toStrictEqual([{ mandate: 'man_4k2' }]);
});

test('it handles search, unchecking and Escape inside the mandate action picker without starting anything', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-effects', [
    { effect: 'garden.pick', operations: ['garden.harvest'] },
  ]);

  const page = ctx.renderPage();

  const start = await page.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(start);

  const picker = await page.findByRole('button', { name: 'Find an action' });

  await ctx.user.click(picker);

  const search = page.getByRole('searchbox', { name: 'Search operations and effects' });

  expect(search).toHaveFocus();

  await ctx.user.type(search, 'harvest{Enter}');

  const effect = await page.findByRole('checkbox', { name: 'garden.pick' });

  await ctx.user.click(effect);
  await ctx.user.click(effect);

  expect(effect).not.toBeChecked();

  await ctx.user.click(search);
  await ctx.user.keyboard('{Escape}');

  expect(search).toHaveValue('');

  await ctx.user.keyboard('{Escape}');

  expect(picker).toHaveFocus();
  expect(page.getByRole('dialog', { name: 'Start a mandate' })).toBeVisible();
  expect(ctx.calls.filter((call) => call.operation === 'rules.propose-mandate')).toHaveLength(0);
});

test('it starts a mandate of two rules that ends at the next midnight', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.propose-mandate', {
    mandate: 'man_4k2',
    expiresAtMs: 1_800_003_600_000,
    rules: [],
  });

  const rendered = ctx.renderPage();

  const opener = await rendered.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(opener);

  const title = await rendered.findByLabelText('Title');

  await ctx.user.type(title, 'Handle my invites');

  await ctx.user.type(
    within(rendered.getByRole('group', { name: 'Rule 1' })).getByLabelText(/^Actions/u),
    'calendar.respond',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));

  expect(rendered.queryByRole('group', { name: 'Rule 1' })).toBeNull();

  const selector = rendered.getByRole('combobox', { name: 'Mandate rule' });

  await ctx.user.selectOptions(selector, '0');

  expect(rendered.getByLabelText(/^Actions/u)).toHaveValue('calendar.respond');

  await ctx.user.selectOptions(selector, '1');

  await ctx.user.type(
    within(rendered.getByRole('group', { name: 'Rule 2' })).getByLabelText(/^Actions/u),
    'calendar.decline',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Start the mandate' }));
  await rendered.findByText(/The mandate is in force until/u);

  expect(
    ctx.calls
      .filter((call) => call.operation === 'rules.propose-mandate')
      .map((call) => call.input),
  ).toStrictEqual([
    {
      title: 'Handle my invites',
      rules: [
        { ruling: 'allow', effects: ['calendar.respond'] },
        { ruling: 'allow', effects: ['calendar.decline'] },
      ],
    },
  ]);
});

test('it says no more that a mandate is in force once it has ended', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.propose-mandate', {
    mandate: 'man_4k2',
    expiresAtMs: 1_800_003_600_000,
    rules: [],
  });

  const rendered = ctx.renderPage();

  const opener = await rendered.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(opener);

  const title = await rendered.findByLabelText('Title');

  await ctx.user.type(title, 'Handle my invites');
  await ctx.user.type(rendered.getByLabelText(/^Actions/u), 'calendar.answer');

  ctx.updateValue('rules.list-standing', {
    mandates: [buildMockListedMandate({ mandate: 'man_4k2', state: 'ended' })],
    rules: [],
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Start the mandate' }));
  await rendered.findByText('Other mandates (1)');

  expect(rendered.queryByText(/The mandate is in force until/u)).toBeNull();
});

test('it keeps the form and says why when nixie refuses the end', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.propose-mandate', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: {
      code: 'expires_past',
      message: 'Propose the mandate again with a later until.',
      nowMs: Date.parse('2031-03-04T00:00:00Z'),
    },
    sentence: 'Propose the mandate again with a later until.',
  });

  const rendered = ctx.renderPage();

  const opener = await rendered.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(opener);

  const title = await rendered.findByLabelText('Title');

  await ctx.user.type(title, 'Handle my invites');
  await ctx.user.type(rendered.getByLabelText(/^Actions/u), 'calendar.answer');
  await ctx.user.click(rendered.getByRole('button', { name: 'Start the mandate' }));

  await waitFor(() => {
    expect(rendered.getByRole('alert').textContent).toMatch(
      /^The mandate did not start\. The end must be later than now, Mar \d, 2031, /u,
    );
  });

  expect(rendered.getByLabelText('Title')).toHaveProperty('value', 'Handle my invites');
});

test('it drops the problem of a rule once you remove the rule, and keeps the focus', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const opener = await rendered.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(opener);

  const title = await rendered.findByLabelText('Title');

  await ctx.user.type(title, 'Handle my invites');
  await ctx.user.type(rendered.getByLabelText(/^Actions/u), 'calendar.answer');
  await ctx.user.click(rendered.getByRole('button', { name: 'Add a rule' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Start the mandate' }));

  expect(rendered.getByRole('alert')).toHaveTextContent(/^Rule 2:/u);

  await ctx.user.click(rendered.getByRole('button', { name: 'Remove rule 2' }));

  expect(rendered.queryByRole('alert')).toBeNull();
  expect(rendered.getByRole('button', { name: 'Add a rule' })).toHaveFocus();
});

test('it drops the refusal of an end once you clear the end', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.propose-mandate', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: {
      code: 'expires_past',
      message: 'Propose the mandate again with a later until.',
      nowMs: Date.parse('2031-03-04T00:00:00Z'),
    },
    sentence: 'Propose the mandate again with a later until.',
  });

  const rendered = ctx.renderPage();

  const opener = await rendered.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(opener);

  const title = await rendered.findByLabelText('Title');

  const ends = rendered.getByLabelText(/^Ends/u);

  await ctx.user.type(title, 'Handle my invites');
  await ctx.user.type(ends, '2026-01-01T09:00');
  await ctx.user.type(rendered.getByLabelText(/^Actions/u), 'calendar.answer');
  await ctx.user.click(rendered.getByRole('button', { name: 'Start the mandate' }));
  await rendered.findByText(/The end must be later than now/u);
  await ctx.user.clear(ends);

  await waitFor(() => {
    expect(rendered.queryByText(/The end must be later than now/u)).toBeNull();
  });
});

test('it says that no rule is in force, and lists the retired ones once you ask', async () => {
  const ctx = setupTest();

  ctx.updateValueByInput('rules.list', (input) =>
    isDeepStrictEqual(input, { state: 'any' }) ? [buildMockListedRule({ state: 'retired' })] : [],
  );

  const rendered = ctx.renderPage();

  await rendered.findByText('No active standing rules.');
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Show retired rules' }));

  const row = await rendered.findByRole('listitem', { name: 'seed orders' });

  expect({
    row: row.textContent,
    empty: rendered.queryByText('No active standing rules.'),
  }).toStrictEqual({
    row: 'seed ordersRetired · Asks you firstAsk before wallet.pay.',
    empty: null,
  });
});

test('it says when the rules did not load, and loads them again on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.list', { kind: 'stopped', hasBegun: false });

  const rendered = ctx.renderPage();

  const again = await rendered.findByRole('button', { name: 'Try again' });

  const alert = rendered.getByRole('alert').textContent;
  const empty = rendered.queryByText('No active standing rules.');

  ctx.updateValue('rules.list', [buildMockListedRule()]);

  await ctx.user.click(again);
  await rendered.findByRole('listitem', { name: 'seed orders' });

  expect({ alert, empty, left: rendered.queryByRole('alert') }).toStrictEqual({
    alert: expect.stringMatching(/^The rules did not load\. /u),
    empty: null,
    left: null,
  });
});

test('it says that a mandate has already ended when End now comes too late', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-standing', { mandates: [buildMockListedMandate()], rules: [] });

  ctx.updateResult('rules.end-mandate', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { code: 'ended' },
  });

  const rendered = ctx.renderPage();

  const menu = await rendered.findByRole('button', { name: 'Actions for Garden invites today' });

  await ctx.user.click(menu);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'End now' }));

  expect(rendered.getByRole('button', { name: 'Keep' })).toHaveFocus();
  expect(ctx.calls.filter((call) => call.operation === 'rules.end-mandate')).toHaveLength(0);

  const button = rendered.getByRole('button', { name: 'End mandate' });

  await ctx.user.click(button);

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe('This mandate has already ended.');
});

test('it keeps the mandate you were typing when it can no longer read the mandates', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const opener = await rendered.findByRole('button', { name: 'Start a mandate' });

  await ctx.user.click(opener);

  const title = await rendered.findByLabelText('Title');

  await ctx.user.type(title, 'Water the orchard');

  ctx.updateResult('rules.list-standing', {
    kind: 'unreachable',
    operation: 'rules.list-standing',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The mandates did not load.', { exact: false });

  expect(rendered.queryByDisplayValue('Water the orchard')).toBeInTheDocument();
});

test('it does not say that no mandate is in force once the mandates fail to load', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  await rendered.findByText('No mandate is in force.');

  ctx.updateResult('rules.list-standing', {
    kind: 'unreachable',
    operation: 'rules.list-standing',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The mandates did not load.', { exact: false });

  expect(rendered.queryByText('No mandate is in force.')).toBeNull();
});

test('it keeps warnings outside a long action list and shows the whole rule when searching', async () => {
  const ctx = setupTest();

  const effects = [
    'garden.sow',
    'garden.water',
    'garden.trim',
    'garden.harvest',
    'garden.mist',
    'garden.feed',
  ];

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      body: { name: 'plant care', ruling: 'ask', effects },
      words: { words: `Ask before ${effects.join(', ')}.` },
      issues: ['Check the scope.'],
    }),
  ]);

  const page = ctx.renderPage();

  const summary = await page.findByText('Full rule');

  expect(summary.closest('details')).not.toHaveAttribute('open');
  expect(page.getByText('Check the scope.').closest('details')).toBeNull();

  await ctx.user.click(summary);

  expect(summary.closest('details')).toHaveAttribute('open');

  await ctx.user.click(summary);

  await ctx.user.type(
    page.getByRole('searchbox', { name: 'Search standing rules' }),
    'garden.feed',
  );

  expect(page.getByText(/Ask before garden.sow/u).closest('details')).toBeNull();
});

test('it filters by decision and finds a rule by a note outside its sentence', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule(),
    buildMockListedRule({
      rule: 'rul_2',
      body: { name: 'outdoor watering', ruling: 'deny', note: 'Drought restrictions' },
      words: { words: 'Deny garden.water.' },
    }),
  ]);

  const page = ctx.renderPage();

  await page.findByRole('link', { name: 'outdoor watering' });
  await ctx.user.type(page.getByRole('searchbox'), 'drought');

  expect(page.getByRole('link', { name: 'outdoor watering' })).toBeInTheDocument();
  expect(page.queryByRole('link', { name: 'seed orders' })).toBeNull();

  await ctx.user.click(page.getByRole('button', { name: 'Clear the search' }));
  await ctx.user.click(page.getByRole('button', { name: /^Refuse/u }));

  expect(page.getByRole('link', { name: 'outdoor watering' })).toBeInTheDocument();
  expect(page.queryByRole('link', { name: 'seed orders' })).toBeNull();
});

test('it keeps the rules on screen while it reads the retired ones', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [buildMockListedRule()]);

  const page = ctx.renderPage();

  await page.findByRole('link', { name: 'seed orders' });

  const reading = ctx.hold('rules.list');

  await ctx.user.click(page.getByRole('checkbox', { name: 'Show retired rules' }));

  const during = page.queryByRole('link', { name: 'seed orders' });

  ctx.release('rules.list');
  reading.resolve();

  expect(during).toBeInTheDocument();
});

test('it says that the rules are of an earlier filter when the retired ones do not load', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [buildMockListedRule()]);

  const page = ctx.renderPage();

  const rule = await page.findByRole('link', { name: 'seed orders' });

  ctx.updateResult('rules.list', { kind: 'unreachable', operation: 'rules.list' });

  await ctx.user.click(page.getByRole('checkbox', { name: 'Show retired rules' }));

  const alert = await page.findByRole('alert');

  expect(alert).toHaveTextContent('The rules did not load. These are still the earlier results.');
  expect(rule).toBeVisible();
});

test('it clears the search and the decision together', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [buildMockListedRule()]);

  const page = ctx.renderPage();

  const search = await page.findByRole('searchbox', { name: 'Search standing rules' });

  await ctx.user.type(search, 'seed');
  await ctx.user.click(page.getByRole('button', { name: /^Refuse/u }));

  expect(page.getByText('No standing rules match these filters.')).toBeInTheDocument();

  await ctx.user.click(page.getByRole('button', { name: 'Clear filters' }));

  expect(page.getByRole('link', { name: 'seed orders' })).toBeInTheDocument();
  expect(search).toHaveFocus();
});

test('it names a rule that stays in force after its mandate ends', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list-standing', { mandates: [buildMockListedMandate({})], rules: [] });
  ctx.updateValue('rules.list', [buildMockListedRule({ rule: 'rul_2' })]);
  ctx.updateValue('rules.end-mandate', { retired: [], kept: ['rul_2'] });

  const page = ctx.renderPage();

  const menu = await page.findByRole('button', { name: 'Actions for Garden invites today' });

  await ctx.user.click(menu);
  await ctx.user.click(page.getByRole('menuitem', { name: 'End now' }));
  await ctx.user.click(page.getByRole('button', { name: 'End mandate' }));

  const alert = await page.findByRole('alert');

  expect(alert).toHaveTextContent('after the mandate ended: seed orders.');
});
