import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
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
    leastDollarsPerQuestion: 0.009,
    ...read,
  };

  const stub = buildStubNixie({
    'recordings.read': recordings,
    'recordings.connect': null,
    'recordings.disconnect': true,
    'recordings.change': null,
  });

  return {
    stub,
    recordings,
    user: userEvent.setup(),
    page: render(<RecordingsPage />, { nixie: stub.nixie }),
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
    sentTo: ctx.page.getByText(/^When the assistant asks/u).textContent,
    disconnect: ctx.page.queryByRole('button', { name: 'Disconnect' }),
  }).toStrictEqual({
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

  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));
  await ctx.page.findByText(/^nixie can listen to a recording that you attach/u);

  expect({ presses: ctx.readPresses(), left: ctx.page.getByLabelText('Key') }).toStrictEqual({
    presses: [{ operation: 'recordings.connect', input: { key: 'pear-pear-pear-pear' } }],
    left: expect.toSatisfy((field: HTMLInputElement) => field.value === ''),
  });
});

test('it keeps the key on the page and says why, when nixie did not save it', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.connect');

  const key = await ctx.page.findByLabelText('Key');

  const form = ctx.page.getByRole('form', { name: 'The key for Orchard Ear' });

  await ctx.user.type(key, 'pear-pear-pear-pear');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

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

  const second = ctx.page.getByLabelText('Dollars for a second of a recording');
  const question = ctx.page.getByLabelText('Dollars for a question');
  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(model);
  await ctx.user.type(model, 'ear-3');
  await ctx.user.clear(second);
  await ctx.user.type(second, '0.00005');
  await ctx.user.clear(question);
  await ctx.user.type(question, '$0.02');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-3', dollarsPerSecond: 0.00005, dollarsPerQuestion: 0.02 },
    },
  ]);
});

test('it sends nothing for a price that is no amount above 0, and says so', async () => {
  const ctx = setupTest({ isConnected: true });

  const question = await ctx.page.findByLabelText('Dollars for a question');

  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(question);
  await ctx.user.type(question, 'free');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  const alert = await ctx.page.findByRole('alert');

  expect({ alert: alert.textContent, presses: ctx.readPresses() }).toStrictEqual({
    alert: 'Write each price in dollars, above 0, such as 0.009.',
    presses: [],
  });
});

test('it loads again after a read that failed', async () => {
  const ctx = setupTest();
  const gate = ctx.stub.hold('recordings.read');

  gate.reject(new ORPCError('FORBIDDEN'));

  const again = await ctx.page.findByRole('button', { name: 'Load it again' });

  ctx.stub.release('recordings.read');

  await ctx.user.click(again);

  const heading = await ctx.page.findByText(/^nixie can’t listen/u);

  expect(heading).toBeInTheDocument();
});
