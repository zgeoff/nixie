import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ConnectForm } from './connect-form.tsx';

function setupTest() {
  const user = userEvent.setup();
  const stub = buildStubNixie({}, { 'coding.connect': { kind: 'stopped', hasBegun: false } });

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <ConnectForm service={null} />
    </QueryClientProvider>,
    { nixie: stub.nixie },
  );

  return { user, stub, queryClient, page };
}

test('it drops a key that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://coding.example');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.type(ctx.page.getByLabelText('Machines, the usual one first'), 'studio/default');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('alert');

  ctx.page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it drops the previous save from the cache when a machine has no target', async () => {
  const ctx = setupTest();
  const machines = ctx.page.getByLabelText('Machines, the usual one first');
  const save = ctx.page.getByRole('button', { name: 'Save' });

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://coding.example');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.type(machines, 'studio/default');
  await ctx.user.click(save);
  await ctx.page.findByRole('alert');
  await ctx.user.clear(machines);
  await ctx.user.type(machines, 'studio');
  await ctx.user.click(save);

  await waitFor(() => {
    expect(ctx.queryClient.getMutationCache().getAll()).toHaveLength(0);
  });
});
