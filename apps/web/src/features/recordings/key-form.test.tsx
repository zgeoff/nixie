import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { KeyForm } from './key-form.tsx';

function setupTest() {
  const user = userEvent.setup();
  const stub = buildStubNixie({ 'recordings.connect': null });

  const queryClient = new QueryClient();

  return {
    user,
    stub,
    queryClient,

    // What the page still holds outside the form.
    readKept: () => ({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }),
  };
}

test('it drops a saved key from the page, and says that nixie has it', async () => {
  const ctx = setupTest();

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeyForm
        recordings={{
          listener: 'Orchard Ear',
          origin: 'https://ear.orchard.test',
          model: 'ear-2',
          dollarsPerSecond: 0.000032,
          dollarsPerQuestion: 0.009,
          isConnected: true,
        }}
      />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.click(page.getByRole('button', { name: 'Replace the key' }));
  await ctx.user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));

  const status = await page.findByText(/^nixie has the key\./u);

  await waitFor(() => {
    expect(ctx.readKept()).toStrictEqual({ saves: 0, presses: undefined });
  });

  expect(status).toBeInTheDocument();

  await ctx.user.click(page.getByRole('button', { name: 'Replace the key' }));

  expect(page.getByLabelText('Key')).toHaveValue('');
});

test('it no longer says that nixie has the key once another save fails', async () => {
  const ctx = setupTest();

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeyForm
        recordings={{
          listener: 'Orchard Ear',
          origin: 'https://ear.orchard.test',
          model: 'ear-2',
          dollarsPerSecond: 0.000032,
          dollarsPerQuestion: 0.009,
          isConnected: true,
        }}
      />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.click(page.getByRole('button', { name: 'Replace the key' }));
  await ctx.user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('status');

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.click(page.getByRole('button', { name: 'Replace the key' }));
  await ctx.user.type(page.getByLabelText('Key'), 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('alert');

  expect(page.queryByRole('status')).toBeNull();
});
