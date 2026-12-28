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

test('it drops a key that got no answer once the form is gone', async () => {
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
          isConnected: false,
        }}
      />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('alert');

  page.unmount();

  await waitFor(() => {
    expect(ctx.readKept()).toStrictEqual({ saves: 0, presses: undefined });
  });
});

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

  await ctx.user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  const status = await page.findByText(/^nixie has the key\./u);

  await waitFor(() => {
    expect(ctx.readKept()).toStrictEqual({ saves: 0, presses: undefined });
  });

  expect(status).toBeInTheDocument();
  expect(page.getByLabelText('Key')).toHaveValue('');
});

test('it keeps a key you typed during a save, and does not say that nixie has it', async () => {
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

  const gate = ctx.stub.hold('recordings.connect');
  const field = page.getByLabelText('Key');

  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(field);
  await ctx.user.type(field, 'plum-plum-plum');

  gate.resolve();

  await page.findByRole('button', { name: 'Save' });

  expect(field).toHaveValue('plum-plum-plum');
  expect(page.queryByRole('status')).toBeNull();
});

test('it saves the key you typed during a save when you press Save again', async () => {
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

  const gate = ctx.stub.hold('recordings.connect');
  const field = page.getByLabelText('Key');

  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(field);
  await ctx.user.type(field, 'plum-plum-plum');

  gate.resolve();

  const save = await page.findByRole('button', { name: 'Save' });

  await ctx.user.click(save);
  await page.findByRole('status');

  expect(field).toHaveValue('');

  expect(ctx.stub.calls.map((call) => call.input)).toStrictEqual([
    { key: 'pear-pear-pear' },
    { key: 'plum-plum-plum' },
  ]);
});

test('it keeps a key you typed during a save that fails', async () => {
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

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  const gate = ctx.stub.hold('recordings.connect');
  const field = page.getByLabelText('Key');

  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(field);
  await ctx.user.type(field, 'plum-plum-plum');

  gate.resolve();

  await page.findByRole('alert');

  expect(field).toHaveValue('plum-plum-plum');
});

test('it sends a key again under its ID after you typed another during a save that failed', async () => {
  const ctx = setupTest();

  const recordings = {
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
    isConnected: true,
  };

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeyForm recordings={recordings} />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  const gate = ctx.stub.hold('recordings.connect');
  const field = page.getByLabelText('Key');

  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('button', { name: 'Saving…' });
  await ctx.user.clear(field);
  await ctx.user.type(field, 'plum-plum-plum');

  gate.resolve();

  await page.findByRole('alert');
  await ctx.user.clear(field);
  await ctx.user.type(field, 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  const ids = ctx.stub.calls.map((call) => call.clientActionID);

  expect(ids).toStrictEqual([expect.toBeString(), ids[0]]);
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

  await ctx.user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('status');

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(page.getByLabelText('Key'), 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('alert');

  expect(page.queryByRole('status')).toBeNull();
});

test('it sends a key again under its ID within 2 minutes of no answer, while the page shows the same', async () => {
  const ctx = setupTest();
  let nowMs = 1_800_000_000_000;
  const nixie = { ...ctx.stub.nixie, now: () => nowMs };

  const recordings = {
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
    isConnected: false,
  };

  const page = render(
    <QueryClientProvider client={ctx.queryClient}>
      <KeyForm recordings={recordings} />
    </QueryClientProvider>,
    { nixie },
  );

  ctx.stub.updateResult('recordings.connect', { kind: 'stopped', hasBegun: false });

  await ctx.user.type(page.getByLabelText('Key'), 'pear-pear-pear');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByRole('alert');

  nowMs += 119_999;

  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(ctx.stub.calls).toHaveLength(2);
  });

  const ids = ctx.stub.calls.map((call) => call.clientActionID);

  expect(ids).toStrictEqual([expect.toBeString(), ids[0]]);
});
