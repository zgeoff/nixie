import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ProviderRow } from './provider-row.tsx';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

function setupTest() {
  return { stub: buildStubNixie({}), user: userEvent.setup() };
}

test('it retries a failed code read without starting another sign-in', async () => {
  const ctx = setupTest();

  const provider = buildMockProvider({
    connect: 'code',
    asks: null,
    signIn: { state: 'waiting', endsAtMs: 120_000, reason: null },
  });

  const rendered = render(<ProviderRow provider={provider} />, { nixie: ctx.stub.nixie });

  await rendered.findByRole('alert');

  ctx.stub.updateValue('models.read-sign-in', {
    address: 'https://sign-in.test/device',
    code: 'LEAF-871',
    endsAtMs: 120_000,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Load the code again' }));

  const code = await rendered.findByText('LEAF-871');

  expect(code).toBeVisible();

  expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual([
    'models.read-sign-in',
    'models.read-sign-in',
  ]);
});

test('it shows the context window alongside the model prices', async () => {
  const ctx = setupTest();

  const rendered = render(<ProviderRow provider={buildMockProvider()} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByText('Models and prices'));

  expect(rendered.getByText('100,000 tokens')).toBeVisible();
});

test('it returns focus to Disconnect when you dismiss the confirmation with Escape', async () => {
  const ctx = setupTest();
  const provider = buildMockProvider({ state: 'connected', fingerprint: '269fcaca' });
  const rendered = render(<ProviderRow provider={provider} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect' }));
  await ctx.user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Disconnect' })).toHaveFocus();
});

test('it warns before you replace a model that you added', async () => {
  const ctx = setupTest();
  const provider = buildMockProvider({ models: [buildMockModel({ isYours: true })] });
  const rendered = render(<ProviderRow provider={provider} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByText('Models and prices'));
  await ctx.user.click(rendered.getByText('Add a model'));
  await ctx.user.keyboard('pear-1');

  expect(rendered.getByRole('button', { name: 'Replace model' })).toBeVisible();
  expect(rendered.getByRole('status')).toHaveTextContent('You already added pear-1');
});

test('it takes you back to Add a model when you cancel registration', async () => {
  const ctx = setupTest();

  const rendered = render(<ProviderRow provider={buildMockProvider()} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByText('Models and prices'));
  await ctx.user.click(rendered.getByText('Add a model'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Cancel' }));

  expect(rendered.getByRole('button', { name: 'Add a model to The orchard' })).toHaveFocus();
});

test('it returns focus to Connect after you cancel with Escape', async () => {
  const ctx = setupTest();

  const rendered = render(<ProviderRow provider={buildMockProvider()} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Connect' }));
  await ctx.user.keyboard('{Escape}');

  expect(rendered.getByRole('button', { name: 'Connect' })).toHaveFocus();
});

test('it returns focus to Connect after you save without moving away', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', null);

  const rendered = render(<ProviderRow provider={buildMockProvider()} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(rendered.getByLabelText('Key'), 'sample-value');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the key' }));

  const connect = await rendered.findByRole('button', { name: 'Connect' });

  expect(connect).toHaveFocus();
});

test('it returns focus to Add a model after you save without moving away', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.set-model', null);

  const rendered = render(<ProviderRow provider={buildMockProvider()} />, {
    nixie: ctx.stub.nixie,
  });

  await ctx.user.click(rendered.getByText('Models and prices'));
  await ctx.user.click(rendered.getByText('Add a model'));
  await ctx.user.type(rendered.getByLabelText(/^ID/u), 'willow-2');
  await ctx.user.type(rendered.getByLabelText('Context window, in tokens'), '12000');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save it' }));

  const add = await rendered.findByRole('button', { name: 'Add a model to The orchard' });

  expect(add).toHaveFocus();
});

test('it keeps focus in search when the key finishes saving', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', null);

  const gate = ctx.stub.hold('models.connect');

  const provider = buildMockProvider({
    models: [buildMockModel(), buildMockModel({ id: 'pine-2', name: 'Pine' })],
  });

  const rendered = render(<ProviderRow provider={provider} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByText('Models and prices'));
  await ctx.user.click(rendered.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(rendered.getByLabelText('Key'), 'sample-value');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save the key' }));

  const search = rendered.getByRole('searchbox');

  await ctx.user.type(search, 'pi');

  gate.resolve();

  await rendered.findByRole('button', { name: 'Connect' });

  expect(search).toHaveFocus();
});

test('it keeps focus in search when the new model finishes saving', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.set-model', null);

  const gate = ctx.stub.hold('models.set-model');

  const provider = buildMockProvider({
    models: [buildMockModel(), buildMockModel({ id: 'pine-2', name: 'Pine' })],
  });

  const rendered = render(<ProviderRow provider={provider} />, { nixie: ctx.stub.nixie });

  await ctx.user.click(rendered.getByText('Models and prices'));
  await ctx.user.click(rendered.getByText('Add a model'));
  await ctx.user.type(rendered.getByLabelText(/^ID/u), 'willow-2');
  await ctx.user.type(rendered.getByLabelText('Context window, in tokens'), '12000');
  await ctx.user.click(rendered.getByRole('button', { name: 'Save it' }));

  const search = rendered.getByRole('searchbox');

  await ctx.user.type(search, 'pi');

  gate.resolve();

  await rendered.findByText('Add a model');

  expect(search).toHaveFocus();
});
