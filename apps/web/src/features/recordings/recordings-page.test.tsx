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
    connectionID: null,
    isConnected: false,
    provider: 'orchard',
    listener: 'Orchard Ear',
    origin: 'https://ear.orchard.test',
    model: 'ear-2',
    dollarsPerSecond: 0.000032,
    dollarsPerQuestion: 0.009,
    ...read,
  };

  const stub = buildStubNixie({
    'recordings.read': recordings,
    'recordings.change': null,
  });

  return {
    stub,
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

test('it tells you to renew a refused credential before using the listener again', async () => {
  const ctx = setupTest({
    connectionID: 'pond',
    unavailable: { kind: 'refused', message: 'Check the key for this account.' },
  });

  const problem = await ctx.page.findByText(/^nixie can’t listen to recordings yet\./u);

  expect(problem).toHaveTextContent('Check the key for this account.');
});

test('it omits the old prices when you choose another listener model', async () => {
  const ctx = setupTest({ connectionID: 'willows', isConnected: true });

  const model = await ctx.page.findByLabelText('Model');

  await ctx.user.clear(model);
  await ctx.user.type(model, 'ear-3');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-3', dollarsPerSecond: null, dollarsPerQuestion: null },
    },
  ]);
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

test('it sends nothing for a price it cannot read, and says so', async () => {
  const ctx = setupTest({ isConnected: true });

  const question = await ctx.page.findByLabelText('Dollars for a question');

  const form = ctx.page.getByRole('form', { name: 'Model and prices' });

  await ctx.user.clear(question);
  await ctx.user.type(question, 'free');
  await ctx.user.click(within(form).getByRole('button', { name: 'Save' }));

  const alert = await ctx.page.findByRole('alert');

  expect({ alert: alert.textContent, presses: ctx.readPresses() }).toStrictEqual({
    alert: 'Enter a price in dollars, such as 0 or 0.009.',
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

test('it restores the suggested price when you clear the per-question price alone', async () => {
  const ctx = setupTest({ connectionID: 'cove', dollarsPerQuestion: 0.04, dollarsPerSecond: 0 });

  const question = await ctx.page.findByLabelText('Dollars for a question');

  await ctx.user.clear(question);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'recordings.change',
      input: { model: 'ear-2', dollarsPerSecond: 0, dollarsPerQuestion: null },
    },
  ]);
});
