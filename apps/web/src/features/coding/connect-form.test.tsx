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

test('it empties the key and says that it saved once nixie has it', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('coding.connect', { serviceID: 'service-1' });

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://coding.example');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.type(ctx.page.getByLabelText('Machines, the usual one first'), 'studio/default');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  const status = await ctx.page.findByRole('status');

  expect(status).toHaveTextContent('Saved.');
  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
});

test('it keeps a key you typed during a save, and does not say that it saved', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('coding.connect', { serviceID: 'service-1' });

  const gate = ctx.stub.hold('coding.connect');
  const key = ctx.page.getByLabelText('Key');

  await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://coding.example');
  await ctx.user.type(key, 'pear-pear-pear');
  await ctx.user.type(ctx.page.getByLabelText('Machines, the usual one first'), 'studio/default');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('button', { name: 'Connecting…' });
  await ctx.user.clear(key);
  await ctx.user.type(key, 'plum-plum-plum');

  gate.resolve();

  await ctx.page.findByRole('button', { name: 'Save' });

  expect(key).toHaveValue('plum-plum-plum');
  expect(ctx.page.queryByRole('status')).toBeNull();
});

test.each([
  { label: 'Address', typed: '/second', shown: 'https://coding.example/second' },
  { label: 'The name nixie signs in with', typed: '-second', shown: 'nixie-second' },
  {
    label: 'Machines, the usual one first',
    typed: ', attic/default',
    shown: 'studio/default, attic/default',
  },
  { label: 'The usual coding agent, if not the service’s own', typed: 'quill', shown: 'quill' },
  { label: 'Private range, if the service is in one', typed: '10.0.0.0/8', shown: '10.0.0.0/8' },
])(
  'it drops the saved key and does not say that it saved when you changed "$label" during a save',
  async (change) => {
    const ctx = setupTest();

    ctx.stub.updateValue('coding.connect', { serviceID: 'service-1' });

    const gate = ctx.stub.hold('coding.connect');

    await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://coding.example');
    await ctx.user.type(ctx.page.getByLabelText('Key'), 'pear-pear-pear');
    await ctx.user.type(ctx.page.getByLabelText('Machines, the usual one first'), 'studio/default');
    await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
    await ctx.page.findByRole('button', { name: 'Connecting…' });
    await ctx.user.type(ctx.page.getByLabelText(change.label), change.typed);

    gate.resolve();

    await ctx.page.findByRole('button', { name: 'Save' });

    expect(ctx.page.getByLabelText('Key')).toHaveValue('');
    expect(ctx.page.getByLabelText(change.label)).toHaveValue(change.shown);
    expect(ctx.page.queryByRole('status')).toBeNull();
  },
);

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
