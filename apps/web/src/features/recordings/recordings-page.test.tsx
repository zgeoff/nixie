import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildOperationKey } from '../../system/act/build-operation-query.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { RecordingsPage } from './recordings-page.tsx';
import type { RecordingsRead } from './types.ts';

function setupTest(read: Partial<RecordingsRead> = {}) {
  const recordings: RecordingsRead = {
    isConnected: false,
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
    ...read,
  };

  const stub = buildStubNixie({
    'recordings.read': recordings,
    'recordings.connect': null,
    'recordings.disconnect': true,
    'recordings.change': null,
  });

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

  return {
    refresh: () => client.invalidateQueries({ queryKey: buildOperationKey('recordings.read') }),
    stub,
    recordings,
    user: userEvent.setup(),
    page: render(
      <QueryClientProvider client={client}>
        <RecordingsPage />
      </QueryClientProvider>,
      { nixie: stub.nixie },
    ),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it says that nixie can not listen yet, and where a recording would go', async () => {
  const ctx = setupTest();

  await ctx.page.findByText(/^nixie can’t listen to recordings yet\./u);

  expect({
    voice: ctx.page.getByText(/use voice typing without a key/u).textContent,
    sentTo: ctx.page.getByText(/^When the assistant asks/u).textContent,
    disconnect: ctx.page.queryByRole('button', { name: 'Disconnect' }),
  }).toStrictEqual({
    voice: 'You can attach recordings and use voice typing without a key.',
    sentTo:
      'When the assistant asks about a recording, nixie sends the recording to Orchard Ear, at ear.orchard.test.',
    disconnect: null,
  });
});

test('it saves the key you paste, takes it off the page, and says that nixie can listen', async () => {
  const ctx = setupTest();

  const key = await ctx.page.findByLabelText('Key');

  const form = ctx.page.getByRole('form', { name: 'The key for Orchard Ear' });

  await ctx.user.type(key, 'pear-pear-pear-pear');

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, isConnected: true });

  await ctx.user.click(within(form).getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByText(/^The assistant can answer questions about recordings/u);

  expect({ presses: ctx.readPresses(), left: ctx.page.queryByLabelText('Key') }).toStrictEqual({
    presses: [{ operation: 'recordings.connect', input: { key: 'pear-pear-pear-pear' } }],
    left: null,
  });
});

test('it keeps the key on the page and says why, when nixie did not save it', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.connect');

  const key = await ctx.page.findByLabelText('Key');

  const form = ctx.page.getByRole('form', { name: 'The key for Orchard Ear' });

  await ctx.user.type(key, 'pear-pear-pear-pear');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save the key' }));

  gate.reject(new ORPCError('SESSION_LOCKED'));

  const alert = await ctx.page.findByRole('alert');

  expect({ alert: alert.textContent, key }).toStrictEqual({
    alert: expect.stringMatching(/^The key was not saved\. /u),
    key: expect.toSatisfy((field: HTMLInputElement) => field.value === 'pear-pear-pear-pear'),
  });
});

test('it erases the key only once you confirm, and says to end it at the service', async () => {
  const ctx = setupTest({ isConnected: true });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  const before = ctx.readPresses();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect' }));

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, isConnected: false });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect it' }));

  const status = await ctx.page.findByRole('status');

  expect({ before, presses: ctx.readPresses(), status: status.textContent }).toStrictEqual({
    before: [],
    presses: [{ operation: 'recordings.disconnect', input: {} }],
    status: 'nixie no longer has the key. It still works at Orchard Ear, so end it there too.',
  });
});

test('it saves another model with its prices', async () => {
  const ctx = setupTest({ isConnected: true });

  const model = await ctx.page.findByLabelText('Model');

  const second = ctx.page.getByLabelText('Dollars per second');
  const question = ctx.page.getByLabelText('Dollars per question');
  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(model);
  await ctx.user.type(model, 'ear-3');
  await ctx.user.clear(second);
  await ctx.user.type(second, '0.00005');
  await ctx.user.clear(question);
  await ctx.user.type(question, '$0.02');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save changes' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-3', dollarsPerSecond: 0.00005, dollarsPerQuestion: 0.02 },
    },
  ]);
});

test('it sends nothing for a price that is no amount above 0, and says so', async () => {
  const ctx = setupTest({ isConnected: true });

  const question = await ctx.page.findByLabelText('Dollars per question');

  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(question);
  await ctx.user.type(question, 'free');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save changes' }));

  const alert = await ctx.page.findByRole('alert');

  expect({ alert: alert.textContent, presses: ctx.readPresses() }).toStrictEqual({
    alert: 'Write each price in dollars, above 0, such as 0.009.',
    presses: [],
  });
});

test('it loads again after a read that failed', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.read');

  await ctx.page.findByText('Loading how nixie listens…');

  expect(ctx.page.queryByLabelText('Key')).toBeNull();

  gate.reject(new ORPCError('FORBIDDEN'));

  const again = await ctx.page.findByRole('button', { name: 'Load it again' });

  ctx.stub.release('recordings.read');

  await ctx.user.click(again);

  const heading = await ctx.page.findByText(/^nixie can’t listen/u);

  expect(heading).toBeInTheDocument();
});

test('it keeps the next model you type while saving the previous change', async () => {
  const ctx = setupTest({ isConnected: true });
  const gate = ctx.stub.hold('recordings.change');

  const field = await ctx.page.findByLabelText('Model');

  await ctx.user.type(field, '-new{Enter}');
  await ctx.page.findByRole('button', { name: 'Saving…' });
  await ctx.user.type(field, '-draft');

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, model: 'ear-2-new' });
  gate.resolve();

  await ctx.page.findByRole('button', { name: 'Save changes' });

  expect(ctx.page.getByLabelText('Model')).toHaveValue('ear-2-new-draft');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'recordings.change', input: { model: 'ear-2-new' } },
  ]);
});

test('it keeps the listening key and drops a cancelled replacement', async () => {
  const ctx = setupTest({ isConnected: true });

  const replace = await ctx.page.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'cloud-pine{Escape}');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Replace the key' }));

  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it keeps new typing without offering to disconnect during a key replacement', async () => {
  const ctx = setupTest({ isConnected: true });
  const gate = ctx.stub.hold('recordings.connect');

  const replace = await ctx.page.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'sun-flower{Enter}');
  await ctx.page.findByRole('button', { name: 'Saving…' });
  await ctx.user.type(ctx.page.getByLabelText('Key'), '-seed{Escape}{Enter}');

  expect(ctx.page.queryByRole('button', { name: 'Disconnect' })).toBeNull();

  gate.resolve();

  await ctx.page.findByRole('button', { name: 'Save the key' });

  expect(ctx.page.getByLabelText('Key')).toHaveValue('sun-flower-seed');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'recordings.connect', input: { key: 'sun-flower' } },
  ]);
});

test('it dismisses disconnect when the listening service disconnects and reconnects', async () => {
  const ctx = setupTest({ isConnected: true });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, isConnected: false });

  await ctx.refresh();
  await ctx.page.findByLabelText('Key');

  ctx.stub.updateValue('recordings.read', ctx.recordings);

  await ctx.refresh();
  await ctx.page.findByText('Key saved');

  expect(ctx.page.queryByRole('button', { name: 'Disconnect it' })).toBeNull();
});

test('it leaves a remote price change alone after you undo your edit', async () => {
  const ctx = setupTest();

  const price = await ctx.page.findByLabelText('Dollars per question');

  await ctx.user.type(price, '2{Backspace}');

  ctx.stub.updateValue('recordings.read', {
    ...ctx.recordings,
    dollarsPerQuestion: 0.023,
    isConnected: true,
  });

  await ctx.refresh();
  await ctx.page.findByText('Key saved');
  await ctx.user.type(ctx.page.getByLabelText('Model'), '-new{Enter}');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'recordings.change', input: { model: 'ear-2-new' } },
  ]);
});

test('it shows the saved model when reloading after a save fails', async () => {
  const ctx = setupTest();

  const field = await ctx.page.findByLabelText('Model');

  const gate = ctx.stub.hold('recordings.read');

  await ctx.user.type(field, '-new{Enter}');

  gate.reject(new ORPCError('FORBIDDEN'));

  await ctx.page.findByRole('alert');
  await ctx.page.findByRole('button', { name: 'Save changes' });

  expect(field).toHaveValue('ear-2-new');
});

test('it keeps a return to the prior model typed during a save', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.change');

  const field = await ctx.page.findByLabelText('Model');

  await ctx.user.type(field, 'x{Enter}');
  await ctx.page.findByRole('button', { name: 'Saving…' });
  await ctx.user.type(field, '{Backspace}');

  ctx.stub.updateValue('recordings.read', { ...ctx.recordings, model: 'ear-2x' });
  gate.resolve();

  const save = await ctx.page.findByRole('button', { name: 'Save changes' });

  expect(field).toHaveValue('ear-2');
  expect(save).toBeEnabled();
});

test('it lets an equivalent price follow the new saved price after leaving the field', async () => {
  const ctx = setupTest();

  const price = await ctx.page.findByLabelText('Dollars per question');

  await ctx.user.type(price, '0');
  await ctx.user.tab();

  ctx.stub.updateValue('recordings.read', {
    ...ctx.recordings,
    dollarsPerQuestion: 0.023,
    isConnected: true,
  });

  await ctx.refresh();
  await ctx.page.findByText('Key saved');

  expect(price).toHaveValue('0.023');
});
