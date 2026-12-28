import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { KeyForm } from './key-form.tsx';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';

function setupTest() {
  const stub = buildStubNixie({}, { 'models.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  return {
    stub,
    queryClient,
    user: userEvent.setup(),
    page: render(
      <QueryClientProvider client={queryClient}>
        <KeyForm provider={buildMockProvider()} />
      </QueryClientProvider>,
      { nixie: stub.nixie },
    ),
  };
}

test('it drops a key that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('alert');

  ctx.page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it closes and forgets what you typed once nixie has the key', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', null);

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.type(ctx.page.getByLabelText(/^Last day it works/u), '2027-03-14');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  const open = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(open);

  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
  expect(ctx.page.getByLabelText(/^Last day it works/u)).toHaveValue('');
});

test('it stays open with a key you typed during a save', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', null);

  const gate = ctx.stub.hold('models.connect');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));

  const field = ctx.page.getByLabelText('Key');

  await ctx.user.type(field, 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('button', { name: 'Connecting…' });
  await ctx.user.clear(field);
  await ctx.user.type(field, 'a-newer-key');

  gate.resolve();

  await ctx.page.findByRole('button', { name: /^(?:Save the key|Connect)$/u });

  expect(ctx.page.queryByLabelText('Key')).toHaveValue('a-newer-key');
});

test('it stays open with a last day you typed during a save, and drops the saved key', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('models.connect', null);

  const gate = ctx.stub.hold('models.connect');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('button', { name: 'Connecting…' });
  await ctx.user.type(ctx.page.getByLabelText(/^Last day it works/u), '2027-03-14');

  gate.resolve();

  await ctx.page.findByRole('button', { name: /^(?:Save the key|Connect)$/u });

  expect(ctx.page.queryByLabelText(/^Last day it works/u)).toHaveValue('2027-03-14');
  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
});

test('it takes a new ID for a key that you paste again after Cancel', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('alert');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('alert');

  expect(new Set(ctx.stub.calls.map((call) => call.clientActionID))).toHaveProperty('size', 2);
});
