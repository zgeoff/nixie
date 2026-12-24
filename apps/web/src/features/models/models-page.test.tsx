import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ModelsPage } from './models-page.tsx';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest(read: Partial<ModelsRead>) {
  const models: ModelsRead = {
    providers: [buildMockProvider()],
    conversation: { choice: null, waiting: null },
    task: { choice: null, waiting: null },
    small: null,
    taskModels: {},
    issues: [],
    ...read,
  };

  const stub = buildStubNixie({
    'models.read': models,
    'models.read-sign-in': null,
    'models.connect': null,
    'models.disconnect': true,
    'models.choose': null,
  });

  return {
    stub,
    models,
    user: userEvent.setup(),
    page: render(<ModelsPage />, { nixie: stub.nixie }),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
    readPressIDs: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => String(call.clientActionID)),
  };
}

test('it sends the pasted key with its last day, then takes the key off the page', async () => {
  const ctx = setupTest({});

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.type(ctx.page.getByLabelText(/^Last day/u), '2027-09-01');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('button', { name: 'Connect' });

  expect([ctx.readPresses(), ctx.page.queryByLabelText('Key')]).toStrictEqual([
    [
      {
        operation: 'models.connect',
        input: { provider: 'orchard', key: 'a-key-to-paste', lastDay: '2027-09-01' },
      },
    ],
    null,
  ]);
});

test('it sends a key again under its ID after no answer, and another key under a new one', async () => {
  const ctx = setupTest({});
  const gate = ctx.stub.hold('models.connect');

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);

  const key = ctx.page.getByLabelText('Key');

  await ctx.user.type(key, 'first-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  // nixie may have kept the first key, and keeps that answer from a locked browser
  gate.reject(new ORPCError('SESSION_LOCKED'));

  await ctx.page.findByRole('alert');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toHaveLength(2);
  });

  await ctx.page.findByRole('alert');
  await ctx.user.clear(key);
  await ctx.user.type(key, 'other-key-to-paste');

  ctx.stub.release('models.connect');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('button', { name: 'Connect' });

  const ids = ctx.readPressIDs();
  const first = ids[0] ?? 'no press';

  expect({ ids, kinds: new Set(ids).size }).toStrictEqual({
    ids: [expect.toBeString(), first, expect.toBeString()],
    kinds: 2,
  });
});

test('it warns before it saves a key for a place on plain http', async () => {
  const ctx = setupTest({ providers: [buildMockProvider({ isPlainHTTP: true })] });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);

  const warning = ctx.page.getByRole('note');

  expect(warning.textContent).toBe('Anyone on your network can read this key.');
});

test('it shows the address and the code of a sign-in once nixie has them', async () => {
  const ctx = setupTest({
    providers: [
      buildMockProvider({
        connect: 'code',
        asks: null,
        signIn: { state: 'waiting', endsAtMs: 1_800_000_900_000, reason: null },
      }),
    ],
  });

  ctx.stub.updateValue('models.read-sign-in', {
    address: 'https://login.test/device',
    code: 'FERN-1234',
    endsAtMs: 1_800_000_900_000,
  });

  const link = await ctx.page.findByRole('link', { name: 'https://login.test/device' });

  const shown = ctx.page.getByRole('group', { name: 'Sign in to The orchard' });

  expect([link.getAttribute('href'), shown.textContent]).toStrictEqual([
    'https://login.test/device',
    expect.stringContaining('FERN-1234'),
  ]);
});

test('it starts a sign-in with no key when you press Connect', async () => {
  const ctx = setupTest({ providers: [buildMockProvider({ connect: 'code', asks: null })] });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.connect', input: { provider: 'orchard' } },
  ]);
});

test('it says why a sign-in failed, and offers to connect again', async () => {
  const ctx = setupTest({
    providers: [
      buildMockProvider({
        connect: 'code',
        asks: null,
        signIn: { state: 'failed', endsAtMs: null, reason: 'The orchard takes no codes now.' },
      }),
    ],
  });

  const alert = await ctx.page.findByRole('alert');

  expect([alert.textContent, ctx.page.getByRole('button', { name: 'Connect' })]).toStrictEqual([
    'The sign-in did not finish. The orchard takes no codes now.',
    expect.anything(),
  ]);
});

test('it says to end the key at the provider after you disconnect it', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider({ state: 'connected', fingerprint: '3f9a11c2' })],
  });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  ctx.stub.updateValue('models.read', { ...ctx.models, providers: [buildMockProvider()] });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect it' }));

  const status = await ctx.page.findByRole('status');

  expect(status.textContent).toBe(
    'nixie no longer has it. It still works at The orchard, so end it there too.',
  );
});

test('it chooses the model you pick for the conversation, at its usual effort', async () => {
  const ctx = setupTest({});

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.click(form.getByRole('button', { name: 'Use it' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: { conversation: { provider: 'orchard', model: 'pear-1', effort: 'medium' } },
    },
  ]);
});

test('it says who gets the summary before you move the conversation to another provider', async () => {
  const ctx = setupTest({
    providers: [
      buildMockProvider({ state: 'connected' }),
      buildMockProvider({
        id: 'meadow',
        name: 'The meadow',
        state: 'connected',
        models: [
          {
            id: 'plum-2',
            name: 'Plum 2',
            contextWindow: 100_000,
            efforts: ['medium'],
            prices: null,
            canPinUpstream: false,
          },
        ],
      }),
    ],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Plum 2');

  expect(form.getByRole('note').textContent).toBe(
    'The conversation goes on in a new transcript that opens with a summary of this one. The summary goes to The meadow.',
  );
});

test('it gives tasks back the model of the conversation', async () => {
  const ctx = setupTest({
    task: { choice: { provider: 'orchard', model: 'pear-1', effort: 'high' }, waiting: null },
  });

  const section = await ctx.page.findByRole('form', { name: 'Tasks' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Model'), 'The same as the conversation');
  await ctx.user.click(form.getByRole('button', { name: 'Use it' }));

  expect(ctx.readPresses()).toStrictEqual([{ operation: 'models.choose', input: { task: null } }]);
});

test('it shows why the conversation waits', async () => {
  const ctx = setupTest({
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: 'The orchard isn’t connected.',
    },
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe('The orchard isn’t connected.');
});
