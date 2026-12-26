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
