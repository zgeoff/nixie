import { expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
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
      erasedResults: 0,
      withdrawnQuestions: 0,
      abandonedSends: 0,
    },
    'rules.list': [buildMockListedRule()],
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
        modules: [
          { name: 'garden', readZone: () => Promise.resolve('Europe/London') },
          { name: 'shed', AfterForget: () => <p>The shed keeps a copy for a week.</p> },
        ],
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
          except: [{ actors: ['actor-host'] }],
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
    save: rendered.getByRole('button', { name: 'Save' }),
  }).toStrictEqual({
    role: 'alert',
    name: expect.objectContaining({ value: 'seed orders in spring' }),
    save: expect.objectContaining({ disabled: true }),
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
    'RulesNo rule has this ID. It may be forgotten.',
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
] as const)('it %s in one press, at the version you read', async (_name, state, button, kind) => {
  const ctx = setupTest();

  ctx.updateValue('rules.list', [buildMockListedRule({ state })]);

  const rendered = ctx.renderPage();

  const control = await rendered.findByRole('button', { name: button });

  await ctx.user.click(control);

  await waitFor(() => {
    expect(ctx.readChanges()).toStrictEqual([{ kind, rule: 'rul_4k2p', base: 3 }]);
  });
});

test("it shows each module's line once a rule is forgotten, and not before", async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  const ask = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(ask);

  const forget = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  const early = rendered.queryByText('The shed keeps a copy for a week.');

  await ctx.user.click(forget);

  const line = await rendered.findByText('The shed keeps a copy for a week.');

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
