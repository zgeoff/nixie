import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { openPresses } from '../../system/act/open-presses.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { KeySection } from './key-section.tsx';
import { buildMockCallsRead } from './test-utils/build-mock-calls-read.ts';

function setupTest() {
  return { user: userEvent.setup(), stub: buildStubNixie({}), queryClient: new QueryClient() };
}

test('it drops a key that got no answer once the form is gone', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('calls.connect', { kind: 'stopped', hasBegun: false });

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeySection read={buildMockCallsRead({ isConnected: false })} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.type(page.getByLabelText('API key'), 'spk-invented');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect({
      saves: ctx.queryClient.getMutationCache().getAll().length,
      presses: openPresses.get(ctx.stub.nixie),
    }).toStrictEqual({ saves: 0, presses: undefined });
  });
});

test('it empties the field once nixie has the key', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.connect', null);

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeySection read={buildMockCallsRead({ isConnected: false })} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const field = page.getByLabelText('API key');

  await ctx.user.type(field, 'spk-invented');
  await ctx.user.click(page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(field).toHaveValue('');
  });
});

test('it keeps a key you typed during a save', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.connect', null);

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeySection read={buildMockCallsRead({ isConnected: false })} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const gate = ctx.stub.hold('calls.connect');
  const field = page.getByLabelText('API key');
  const save = page.getByRole('button', { name: 'Save the key' });

  await ctx.user.type(field, 'spk-invented');
  await ctx.user.click(save);

  await waitFor(() => {
    expect(save).toBeDisabled();
  });

  await ctx.user.clear(field);
  await ctx.user.type(field, 'spk-newer');

  gate.resolve();

  await waitFor(() => {
    expect(save).toBeEnabled();
  });

  expect(field).toHaveValue('spk-newer');
});

test('it closes a disconnect question and prevents disconnecting during a key replacement', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.connect', null);

  const gate = ctx.stub.hold('calls.connect');

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeySection read={buildMockCallsRead()} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.click(page.getByRole('button', { name: 'Disconnect' }));
  await ctx.user.keyboard('{Escape}');
  await ctx.user.click(page.getByRole('button', { name: 'Replace API key' }));
  await ctx.user.type(page.getByLabelText('API key'), 'spk-replacement');
  await ctx.user.click(page.getByRole('button', { name: 'Replace the key' }));

  try {
    expect(page.queryByRole('button', { name: 'Disconnect it' })).toBeNull();
    expect(page.getByRole('button', { name: 'Disconnect' })).toBeDisabled();
  } finally {
    gate.resolve();
  }

  await waitFor(() => {
    expect(page.getByRole('button', { name: 'Disconnect' })).toBeEnabled();
  });
});

test('it prevents a key replacement until the disconnect finishes', async () => {
  const ctx = setupTest();

  ctx.stub.updateValue('calls.disconnect', true);

  const gate = ctx.stub.hold('calls.disconnect');

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeySection read={buildMockCallsRead()} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  await ctx.user.click(page.getByRole('button', { name: 'Replace API key' }));

  const field = page.getByLabelText('API key');

  await ctx.user.type(field, 'spk-replacement');
  await ctx.user.keyboard('{Escape}');

  expect(field).not.toBeInTheDocument();

  await ctx.user.click(page.getByRole('button', { name: 'Disconnect' }));
  await ctx.user.click(page.getByRole('button', { name: 'Disconnect it' }));

  try {
    await ctx.user.click(page.getByRole('button', { name: 'Replace API key' }));
    await ctx.user.keyboard('{Enter}');

    expect(ctx.stub.calls.map((call) => call.operation)).toStrictEqual(['calls.disconnect']);
    expect(page.getByRole('button', { name: 'Replace API key' })).toBeDisabled();
    expect(page.queryByLabelText('API key')).toBeNull();
  } finally {
    gate.resolve();
  }

  await page.findByRole('button', { name: 'Disconnect' });
});
