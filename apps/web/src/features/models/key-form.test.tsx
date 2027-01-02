import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { KeyForm } from './key-form.tsx';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

function setupTest() {
  const stub = buildStubNixie({}, { 'models.connect': { kind: 'stopped', hasBegun: false } });

  return {
    stub,
    user: userEvent.setup(),
    page: render(<KeyForm provider={buildMockProvider()} />, { nixie: stub.nixie }),
  };
}

test('it closes and forgets what you typed once nixie has the key', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', { connectionID: 'grove', pending: false });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.type(ctx.page.getByLabelText(/^Last day it works/u), '2027-03-14');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  const open = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(open);

  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
  expect(ctx.page.getByLabelText(/^Last day it works/u)).toHaveValue('');
});

test('it keeps the submitted account and its uses together until the save finishes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', { connectionID: 'grove', pending: false });
  ctx.stub.updateValue('models.allow', null);

  const gate = ctx.stub.hold('models.connect');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));

  const label = ctx.page.getByLabelText('Account name');
  const field = ctx.page.getByLabelText('Key');
  const lastDay = ctx.page.getByLabelText(/^Last day it works/u);
  const allow = ctx.page.getByRole('checkbox', { name: 'Allow conversation' });

  await ctx.user.type(label, 'Grove');
  await ctx.user.type(field, 'a-key-to-paste');
  await ctx.user.type(lastDay, '2030-03-11');
  await ctx.user.click(allow);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('button', { name: 'Connecting…' });

  expect(field).toBeDisabled();
  expect(lastDay).toBeDisabled();
  expect(allow).toBeDisabled();
  expect(label).toBeDisabled();
  expect(ctx.page.getByRole('button', { name: 'Cancel' })).toBeDisabled();

  gate.resolve();

  await ctx.page.findByText('Grove connected. Setup complete.');

  expect(ctx.page.queryByLabelText('Key')).not.toBeInTheDocument();

  expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual([
    'models.connect',
    'models.allow',
  ]);
});

test('it takes a new ID for a key that you paste again after Cancel', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('alert');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('alert');

  expect(new Set(ctx.stub.calls.map((call) => call.clientActionID))).toHaveProperty('size', 2);
});
