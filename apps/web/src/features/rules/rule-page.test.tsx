import { expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { RulePage } from './rule-page.tsx';
import { rulesModule } from './rules-module.tsx';
import { buildMockListedRule } from './test-utils/build-mock-listed-rule.ts';

function setupTest() {
  const stub = buildStubNixie({
    'kernel.actors': [],
    'kernel.forget': {
      erasedEvents: 1,
    },
    'rules.list': [buildMockListedRule()],
    'rules.list-effects': [],
    'rules.history': [],
    'rules.change': { rule: 'rul_4k2p', version: 4 },
  });

  return {
    ...stub,
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls.filter((call) => call.operation === 'rules.change').map((call) => call.input),
    renderPage: () =>
      renderWithRouter(<RulePage rule="rul_4k2p" />, {
        modules: [{ name: 'garden', readZone: () => Promise.resolve('Europe/London') }],
        nixie: stub.nixie,
      }),
  };
}

test('it sends the edited rule against the version you opened, with what the form can not show', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const ruling = await rendered.findByLabelText('What nixie does');

  await ctx.user.selectOptions(ruling, 'Refuse it');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const saved = await rendered.findByText('Saved as version 4.');

  expect({ role: saved.role, changes: ctx.readChanges() }).toStrictEqual({
    role: 'status',
    changes: [
      {
        kind: 'edit',
        rule: 'rul_4k2p',
        base: 3,
        body: {
          name: 'seed orders',
          ruling: 'deny',
          effects: ['wallet.pay'],
          except: [{ system: ['host'] }],
        },
      },
    ],
  });
});

test('it keeps your draft when the rule changed while you wrote, and saves it over the newer version', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.change', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { code: 'stale', current: 5 },
  });

  const rendered = ctx.renderPage();

  const name = await rendered.findByLabelText('Name');

  await ctx.user.type(name, ' in spring');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const saveOver = await rendered.findByRole('button', { name: 'Save over version 5' });

  ctx.updateValue('rules.change', { rule: 'rul_4k2p', version: 6 });

  await ctx.user.click(saveOver);
  await rendered.findByText('Saved as version 6.');

  expect(ctx.readChanges()).toMatchObject([
    { base: 3, body: { name: 'seed orders in spring' } },
    { base: 5, body: { name: 'seed orders in spring' } },
  ]);
});

test('it says a rule was forgotten while you wrote, keeps the draft and saves nothing', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const name = await rendered.findByLabelText('Name');

  await ctx.user.type(name, ' in spring');

  ctx.updateValue('rules.list', []);

  ctx.updateResult('rules.change', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { code: 'missing' },
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));

  const alert = await rendered.findByText(/This rule was forgotten while you wrote/u);

  expect({
    role: alert.role,
    name: rendered.getByLabelText('Name'),
    save: rendered.getByRole('button', { name: 'Save' }).getAttribute('aria-disabled'),
  }).toStrictEqual({
    role: 'alert',
    name: expect.objectContaining({ value: 'seed orders in spring' }),
    save: 'true',
  });
});

test('it takes the form away with a rule forgotten elsewhere when you changed nothing in it', async () => {
  const ctx = setupTest();

  const rendered = renderLivePages({
    stub: ctx,
    module: rulesModule,
    path: '/rules/rul_4k2p',
  });

  await rendered.findByLabelText('Name');

  ctx.updateValue('rules.list', []);

  await rendered.readAgainAfterErase('rules.list');
  await rendered.findByText('No rule has this ID. It may be forgotten.');

  expect(rendered.getByRole('main').textContent).toBe(
    'RulesRuleNo rule has this ID. It may be forgotten.',
  );
});

test('it takes the form away with a rule forgotten elsewhere after your save of it', async () => {
  const ctx = setupTest();

  const rendered = renderLivePages({
    stub: ctx,
    module: rulesModule,
    path: '/rules/rul_4k2p',
  });

  const name = await rendered.findByLabelText('Name');

  await ctx.user.type(name, ' in spring');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('Saved as version 4.');

  ctx.updateValue('rules.list', []);

  await rendered.readAgainAfterErase('rules.list');
  await rendered.findByText('No rule has this ID. It may be forgotten.');

  expect(rendered.queryByLabelText('Name')).toBeNull();
});

test('it keeps your draft off a forgotten rule when a later read of the rules fails', async () => {
  const ctx = setupTest();

  const rendered = renderLivePages({
    stub: ctx,
    module: rulesModule,
    path: '/rules/rul_4k2p',
  });

  const name = await rendered.findByLabelText('Name');

  await ctx.user.type(name, ' in spring');

  ctx.updateValue('rules.list', []);

  await rendered.readAgainAfterErase('rules.list');
  await rendered.findByText(/This rule was forgotten while you wrote/u);

  ctx.updateResult('rules.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the store is full',
  });

  await rendered.readAgainAfterErase('rules.list');
  await rendered.findByText(/^The rule did not load/u);

  expect({
    name: rendered.getByLabelText('Name'),
    save: rendered.getByRole('button', { name: 'Save' }),
  }).toStrictEqual({
    name: expect.objectContaining({ value: 'seed orders in spring' }),
    save: expect.objectContaining({ disabled: true }),
  });
});

test.each([
  ['retires a rule in force', 'active', 'Retire', 'retire'],
  ['restores a retired rule', 'retired', 'Restore', 'restore'],
] as const)(
  'it %s after confirmation, at the version you read',
  async (_name, state, button, kind) => {
    const ctx = setupTest();

    ctx.updateValue('rules.list', [buildMockListedRule({ state })]);

    const rendered = ctx.renderPage();

    const control = await rendered.findByRole('button', { name: button });

    await ctx.user.click(control);

    expect(ctx.readChanges()).toHaveLength(0);

    await ctx.user.click(rendered.getByRole('button', { name: `${button} rule` }));

    await waitFor(() => {
      expect(ctx.readChanges()).toStrictEqual([{ kind, rule: 'rul_4k2p', base: 3 }]);
    });
  },
);

test('it warns of older backups once a rule is forgotten, and not before', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const ask = await rendered.findByRole('button', { name: 'Rule actions' });

  await ctx.user.click(ask);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  await ctx.user.click(forget);

  const line = await rendered.findByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  expect(early).toBeNull();
  expect(line).toBeInTheDocument();
});

test('it offers no editor for a retired rule', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [buildMockListedRule({ state: 'retired' })]);

  const rendered = ctx.renderPage();

  await rendered.findByRole('button', { name: 'Restore' });

  expect(rendered.queryByRole('button', { name: 'Save' })).toBeNull();
});

test('it refuses a stale retirement confirmation when a later version arrives', async () => {
  const ctx = setupTest();
  const page = renderLivePages({ stub: ctx, module: rulesModule, path: '/rules/rul_4k2p' });

  const retire = await page.findByRole('button', { name: 'Retire' });

  await ctx.user.click(retire);

  ctx.updateValue('rules.list', [buildMockListedRule({ version: 4 })]);

  await page.readAgainAfterErase('rules.list');
  await page.findByText('The rule changed. Read the latest version first.');

  expect(page.getByRole('button', { name: 'Retire rule' })).toBeDisabled();
  expect(ctx.readChanges()).toHaveLength(0);
});

test('it says that the rule changed when a retire comes too late, and retires the newer version next', async () => {
  const ctx = setupTest();

  ctx.updateResult('rules.change', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { code: 'stale', current: 4 },
  });

  const rendered = ctx.renderPage();

  const retire = await rendered.findByRole('button', { name: 'Retire' });

  ctx.updateValue('rules.list', [buildMockListedRule({ version: 4 })]);

  await ctx.user.click(retire);
  await ctx.user.click(rendered.getByRole('button', { name: 'Retire rule' }));

  const alert = await rendered.findByRole('alert');

  await rendered.findByText(/Version 4 · changed/u);

  expect(rendered.getByRole('button', { name: 'Retire rule' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Retire' }));
  await ctx.user.click(rendered.getByRole('button', { name: 'Retire rule' }));

  await waitFor(() => {
    expect(ctx.readChanges()).toHaveLength(2);
  });

  expect({ alert: alert.textContent, changes: ctx.readChanges() }).toStrictEqual({
    alert:
      'The rule was not retired. The rule changed since this page showed it. Read it, then press again.',
    changes: [
      { kind: 'retire', rule: 'rul_4k2p', base: 3 },
      { kind: 'retire', rule: 'rul_4k2p', base: 4 },
    ],
  });
});

test('it lists every version of the rule, the newest first, with who made it', async () => {
  const ctx = setupTest();

  ctx.updateValue('kernel.actors', [
    { id: 'actor-assistant', role: 'assistant', label: 'the assistant' },
  ]);

  ctx.updateValue('rules.history', [
    {
      version: 1,
      actorID: 'actor-assistant',
      atMs: 1_800_000_000_000,
      body: { name: 'seed orders', ruling: 'ask' },
    },
    { version: 2, actorID: 'actor-assistant', atMs: 1_800_000_060_000, body: null },
  ]);

  const rendered = ctx.renderPage();

  const history = await rendered.findByRole('region', { name: 'History' });

  await within(history).findByText('seed orders · ask');

  expect(
    within(history)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    expect.stringMatching(/^Version 2 by the assistant.*Retired, or would not open\.$/u),
    expect.stringMatching(/^Version 1 by the assistant.*seed orders · ask/u),
  ]);
});

test('it says that no rule has the ID of an old link', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', []);

  const rendered = ctx.renderPage();

  const alert = await rendered.findByRole('alert');

  expect(alert.textContent).toBe('No rule has this ID. It may be forgotten.');
});

test('it tests an edit in the place of the rule, and hides the result once you edit again', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.test', {
    current: { kind: 'ask', text: '', credits: [{ rule: 'rul_4k2p', version: 3, isDraft: false }] },
    draft: {
      kind: 'deny',
      text: '',
      credits: [{ rule: 'rul_4k2p', version: 4, isDraft: true }],
      words: { words: 'Refuse wallet.pay.' },
    },
    issues: ['No operation has the effect wallet.pay.'],
  });

  const rendered = ctx.renderPage();

  const ruling = await rendered.findByLabelText('What nixie does');

  await ctx.user.selectOptions(ruling, 'Refuse it');
  await ctx.user.type(rendered.getByLabelText('Operation'), 'wallet.pay');
  await ctx.user.click(rendered.getByRole('button', { name: 'Test' }));

  const result = await rendered.findByLabelText('Test result');

  const text = result.textContent;

  await ctx.user.selectOptions(ruling, 'Allow it');

  const status = rendered.getByText(/changed since the last test/u);

  expect({
    text,
    role: status.role,
    result: rendered.queryByLabelText('Test result'),
    tested: ctx.calls.filter((call) => call.operation === 'rules.test').map((call) => call.input),
    changes: ctx.readChanges(),
  }).toStrictEqual({
    text: 'With the rules in forceAsks you first. Decided by seed orders (version 3).With your draftRefused. Decided by your draft (version 4).!ProblemsNo operation has the effect wallet.pay.',
    role: 'status',
    result: null,
    tested: [
      expect.objectContaining({
        draft: { rule: 'rul_4k2p', body: expect.objectContaining({ ruling: 'deny' }) },
      }),
    ],
    changes: [],
  });
});

test('it says what the test needs, and then why a test did not run', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const run = await rendered.findByRole('button', { name: 'Test' });

  await ctx.user.click(run);

  const missing = rendered.getByRole('alert').textContent;

  await ctx.user.type(rendered.getByLabelText('Operation'), 'wallet.pay');
  await ctx.user.click(run);

  const failed = await rendered.findByText(/^The test did not run\./u);

  expect({
    missing,
    role: failed.role,
    alerts: rendered.getAllByRole('alert').length,
  }).toStrictEqual({ missing: 'Name the operation the action runs.', role: 'alert', alerts: 1 });
});

test('it takes one check out of the rule and keeps the others', async () => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [
    buildMockListedRule({
      body: {
        name: 'seed orders',
        ruling: 'ask',
        checks: [
          { arg: 'account', op: 'eq', value: 'garden' },
          { arg: 'shop', op: 'eq', value: 'seeds' },
        ],
      },
    }),
  ]);

  const rendered = ctx.renderPage();

  const remove = await rendered.findByRole('button', { name: 'Remove check 1' });

  await ctx.user.click(remove);
  await ctx.user.click(rendered.getByRole('button', { name: 'Save' }));
  await rendered.findByText('Saved as version 4.');

  expect(ctx.readChanges()).toStrictEqual([
    {
      kind: 'edit',
      rule: 'rul_4k2p',
      base: 3,
      body: {
        name: 'seed orders',
        ruling: 'ask',
        checks: [{ arg: 'shop', op: 'eq', value: 'seeds' }],
      },
    },
  ]);
});
