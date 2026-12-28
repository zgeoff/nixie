import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ProviderForm } from './provider-form.tsx';

function setupTest() {
  return { user: userEvent.setup(), stub: buildStubNixie({}), queryClient: new QueryClient() };
}

test('it drops a key that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('images.read-settings', {
    defaultProfile: 'first',
    profiles: {},
    providers: [],
  });

  ctx.stub.updateResult('images.connect', { kind: 'stopped', hasBegun: false });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(page.getByLabelText('API key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the field once nixie has a key you typed with spaces around it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('images.read-settings', {
    defaultProfile: 'first',
    profiles: {},
    providers: [],
  });

  ctx.stub.updateValue('images.connect', null);

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const field = page.getByLabelText('API key');

  await ctx.user.type(field, ' pear-pear-pear ');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });
});

test('it keeps a key you typed during a save', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('images.read-settings', {
    defaultProfile: 'first',
    profiles: {},
    providers: [],
  });

  ctx.stub.updateValue('images.connect', null);

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <ProviderForm provider={{ id: 'meadow', name: 'Meadow', isConnected: false }} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const gate = ctx.stub.hold('images.connect');
  const field = page.getByLabelText('API key');
  const save = page.getByRole('button', { name: 'Save' });

  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(save);

  await waitFor(() => {
    expect(save).toBeDisabled();
  });

  await ctx.user.clear(field);
  await ctx.user.type(field, 'plum-plum-plum');

  gate.resolve();

  await waitFor(() => {
    expect(save).toBeEnabled();
  });

  expect(field).toHaveValue('plum-plum-plum');
});
