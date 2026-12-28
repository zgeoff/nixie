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

  const recordings = {
    isConnected: true,
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
  };

  const page = render(
    <QueryClientProvider client={queryClient}>
      <KeyForm recordings={recordings} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  return {
    user,
    stub,
    page,

    // What the page still holds outside the form.
    readKept: () => ({
      saves: queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(stub.nixie),
    }),
  };
}

test('it drops a key that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('alert');

  ctx.page.unmount();

  await waitFor(() => {
    expect(ctx.readKept()).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it drops a saved key from the page, and says that nixie has it', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  const status = await ctx.page.findByText(/^nixie has the key\./u);

  await waitFor(() => {
    expect(ctx.readKept()).toStrictEqual({ saves: 0, presses: undefined });
  });

  expect(status).toBeInTheDocument();
});

test('it no longer says that nixie has the key once another save fails', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('status');

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(ctx.page.getByLabelText('Key'), 'plum-plum-plum');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('alert');

  expect(ctx.page.queryByRole('status')).toBeNull();
});

test('it sends a key again under its ID after no answer', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('alert');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  const ids = ctx.stub.calls.map((call) => call.clientActionID);

  expect(ids).toStrictEqual([expect.toBeString(), ids[0]]);
});
