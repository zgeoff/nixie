import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ModelsPage } from './models-page.tsx';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest(read: Partial<ModelsRead>) {
  const models: ModelsRead = {
    providers: [buildMockProvider()],
    conversation: { choice: null, waiting: null },
    task: { choice: null, waiting: null },
    small: null,
    taskModels: {},
    agentModels: {},
    contextWindows: { conversation: null, task: null },
    copies: null,
    issues: [],
    ...read,
  };

  const stub = buildStubNixie({
    'models.read': models,
    'models.read-sign-in': null,
    'models.connect': null,
    'models.disconnect': true,
    'models.choose': null,
    'models.set-model': null,
    'models.keep-copies': { isOn: true, untilMs: null },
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

test('it saves no key, and keeps what you pasted, when you close the passkey sheet', async () => {
  const ctx = setupTest({});

  ctx.stub.updateResult('models.connect', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe(
    'The key was not saved. You closed the passkey sheet, so nothing changed.',
  );

  expect(ctx.page.getByLabelText('Key')).toHaveValue('a-key-to-paste');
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

test('it promises no summary when you pick a model at another provider', async () => {
  const ctx = setupTest({
    providers: [
      buildMockProvider({ state: 'connected' }),
      buildMockProvider({
        id: 'meadow',
        name: 'The meadow',
        state: 'connected',
        models: [
          buildMockModel({ id: 'plum-2', name: 'Plum 2', efforts: ['medium'], prices: null }),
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

  expect({
    canSave: !form.getByRole('button', { name: 'Use it' }).hasAttribute('disabled'),
    note: form.queryByRole('note'),
  }).toStrictEqual({ canSave: true, note: null });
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

test('it keeps the cache for an hour, and pins the one provider behind the model', async () => {
  const ctx = setupTest({
    providers: [
      buildMockProvider({ state: 'connected', models: [buildMockModel({ canPinUpstream: true })] }),
    ],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.click(form.getByText('More settings'));
  await ctx.user.selectOptions(form.getByLabelText('Keep the prompt cache for'), 'hour');
  await ctx.user.type(form.getByLabelText(/^Only from/u), 'grove');
  await ctx.user.click(form.getByRole('button', { name: 'Use it' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        conversation: {
          provider: 'orchard',
          model: 'pear-1',
          effort: 'medium',
          cacheFor: 'hour',
          upstream: 'grove',
        },
      },
    },
  ]);
});

test('it sets a window alone, and takes none that the model can’t hold', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider({ state: 'connected' })],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);
  const field = form.getByLabelText(/^Most tokens/u);
  const use = form.getByRole('button', { name: 'Use it' });

  await ctx.user.type(field, '100001');

  const over = use.hasAttribute('disabled');

  await ctx.user.clear(field);
  await ctx.user.type(field, '0');

  const under = use.hasAttribute('disabled');

  await ctx.user.clear(field);
  await ctx.user.type(field, '60000');
  await ctx.user.click(use);

  expect({ over, under, presses: ctx.readPresses() }).toStrictEqual({
    over: true,
    under: true,
    presses: [{ operation: 'models.choose', input: { contextWindows: { conversation: 60_000 } } }],
  });
});

test('it gives the whole window back when you empty the field of tasks', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider({ state: 'connected' })],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
    contextWindows: { conversation: null, task: 60_000 },
  });

  const section = await ctx.page.findByRole('form', { name: 'Tasks' });

  const form = within(section);

  await ctx.user.clear(form.getByLabelText(/^Most tokens/u));
  await ctx.user.click(form.getByRole('button', { name: 'Use it' }));

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.choose', input: { contextWindows: { task: null } } },
  ]);
});

test('it adds a model for tasks', async () => {
  const ctx = setupTest({});

  const add = await ctx.page.findByRole('button', { name: 'Add a model for tasks' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model for tasks' }));

  await ctx.user.type(form.getByLabelText(/^Name/u), 'careful');
  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.selectOptions(form.getByLabelText('Effort'), 'high');
  await ctx.user.type(form.getByLabelText(/^What it is for/u), 'For a plan.');
  await ctx.user.click(form.getByRole('button', { name: 'Save it' }));
  await ctx.page.findByRole('button', { name: 'Add a model for tasks' });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        taskModels: {
          careful: {
            choice: { provider: 'orchard', model: 'pear-1', effort: 'high' },
            about: 'For a plan.',
          },
        },
      },
    },
  ]);
});

test('it saves a model that agents can choose', async () => {
  const ctx = setupTest({});

  const add = await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model for agents' }));

  await ctx.user.type(form.getByLabelText(/^Name/u), 'swift');
  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.type(form.getByLabelText(/^What it is for/u), 'For short replies.');
  await ctx.user.click(form.getByRole('button', { name: 'Save it' }));
  await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        agentModels: {
          swift: {
            choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
            about: 'For short replies.',
          },
        },
      },
    },
  ]);
});

test('it saves over no model for tasks that has the name already', async () => {
  const ctx = setupTest({
    taskModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const add = await ctx.page.findByRole('button', { name: 'Add a model for tasks' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model for tasks' }));

  await ctx.user.type(form.getByLabelText(/^Name/u), 'careful');
  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.type(form.getByLabelText(/^What it is for/u), 'For a review.');

  expect([
    form.getByRole('alert').textContent,
    form.getByRole('button', { name: 'Save it' }).hasAttribute('disabled'),
  ]).toStrictEqual(['There is a model named careful already. Change that one.', true]);
});

test('it changes what a model for tasks is for, and keeps the rest', async () => {
  const ctx = setupTest({
    taskModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const change = await ctx.page.findByRole('button', { name: 'Change careful' });

  await ctx.user.click(change);

  const form = within(ctx.page.getByRole('form', { name: 'Change careful' }));

  await ctx.user.type(form.getByLabelText(/^What it is for/u), ' Slow.');
  await ctx.user.click(form.getByRole('button', { name: 'Save it' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      {
        operation: 'models.choose',
        input: {
          taskModels: {
            careful: {
              choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
              about: 'For a plan. Slow.',
            },
          },
        },
      },
    ]);
  });
});

test('it says that a task on the model waits before you remove it', async () => {
  const ctx = setupTest({
    taskModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const remove = await ctx.page.findByRole('button', { name: 'Remove careful' });

  await ctx.user.click(remove);

  const confirmation = ctx.page.getByRole('group', { name: 'Remove careful' });
  const text = confirmation.textContent;

  await ctx.user.click(within(confirmation).getByRole('button', { name: 'Remove it' }));

  expect({ text, presses: ctx.readPresses() }).toStrictEqual({
    text: expect.stringContaining('A task that is on it already waits'),
    presses: [{ operation: 'models.choose', input: { taskModels: { careful: null } } }],
  });
});

test('it adds a model that the list lacks, with the usual effort first', async () => {
  const ctx = setupTest({});

  const add = await ctx.page.findByText('Add a model');

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.type(form.getByLabelText(/^ID/u), ' thistle-2 ');
  await ctx.user.type(form.getByLabelText('Context window, in tokens'), '256000');
  await ctx.user.click(form.getByLabelText('high'));
  await ctx.user.selectOptions(form.getByLabelText('Usual effort'), 'high');
  await ctx.user.type(form.getAllByLabelText('Input')[0] ?? document.body, '1.5');
  await ctx.user.type(form.getAllByLabelText('Output')[0] ?? document.body, '6');
  await ctx.user.click(form.getByRole('button', { name: 'Save it' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.set-model',
      input: {
        provider: 'orchard',
        id: 'thistle-2',
        model: {
          contextWindow: 256_000,
          efforts: ['high', 'medium'],
          prices: { input: 1.5, output: 6 },
          canLoadTools: true,
        },
      },
    },
  ]);
});

test('it adds a price for long prompts and the pictures of a model that can’t load tools', async () => {
  const ctx = setupTest({});

  const add = await ctx.page.findByText('Add a model');

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.type(form.getByLabelText(/^ID/u), 'thistle-2');
  await ctx.user.type(form.getByLabelText('Context window, in tokens'), '256000');
  await ctx.user.type(form.getAllByLabelText('Input')[0] ?? document.body, '1.5');
  await ctx.user.type(form.getAllByLabelText('Output')[0] ?? document.body, '6');
  await ctx.user.click(form.getByText('Long prompts, pictures and tools'));
  await ctx.user.type(form.getByLabelText(/^A prompt is long/u), '200000');
  await ctx.user.type(form.getAllByLabelText('Input')[1] ?? document.body, '3');
  await ctx.user.type(form.getAllByLabelText('Output')[1] ?? document.body, '12');
  await ctx.user.selectOptions(form.getByLabelText('Pictures'), 'It takes some');
  await ctx.user.type(form.getByLabelText('Most pictures in one request'), '4');
  await ctx.user.type(form.getByLabelText('Most MiB of pictures in one request'), '8');
  await ctx.user.click(form.getByLabelText(/^It can load a tool/u));
  await ctx.user.click(form.getByRole('button', { name: 'Save it' }));

  expect(ctx.readPresses().map((press) => press.input)).toStrictEqual([
    {
      provider: 'orchard',
      id: 'thistle-2',
      model: {
        contextWindow: 256_000,
        efforts: ['medium'],
        prices: {
          input: 1.5,
          output: 6,
          longPrompt: { input: 3, output: 12, overTokens: 200_000 },
        },
        pictures: { count: 4, bytes: 8 * 1024 * 1024 },
        canLoadTools: false,
      },
    },
  ]);
});

test('it adds no model that the list has already', async () => {
  const ctx = setupTest({});

  const add = await ctx.page.findByText('Add a model');

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.type(form.getByLabelText(/^ID/u), 'pear-1');

  expect([
    form.getByRole('alert').textContent,
    form.getByRole('button', { name: 'Save it' }).hasAttribute('disabled'),
  ]).toStrictEqual([
    'nixie already lists pear-1 for The orchard, so there is nothing to add.',
    true,
  ]);
});

test('it removes only a model that you typed in', async () => {
  const ctx = setupTest({
    providers: [
      buildMockProvider({
        models: [buildMockModel(), buildMockModel({ id: 'fig-3', name: 'Fig 3', isYours: true })],
      }),
    ],
  });

  const remove = await ctx.page.findByRole('button', { name: /^Remove/u, hidden: true });

  await ctx.user.click(remove);

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.set-model', input: { provider: 'orchard', id: 'fig-3', model: null } },
  ]);
});

test('it saves nothing when you press Cancel or Keep', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider({ state: 'connected', fingerprint: '3f9a11c2' })],
    taskModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const replace = await ctx.page.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(replace);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));
  await ctx.user.click(ctx.page.getByText('Add a model'));

  const added = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.click(added.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Add a model for tasks' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Change careful' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Remove careful' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it loads the models again when you press the button after a failed read', async () => {
  const ctx = setupTest({});

  ctx.stub.hold('models.read').reject(new ORPCError('UNAUTHORIZED'));

  const again = await ctx.page.findByRole('button', { name: 'Load them again' });

  ctx.stub.release('models.read');

  await ctx.user.click(again);

  const row = await ctx.page.findByRole('listitem', { name: 'The orchard' });

  expect(row).toBeVisible();
});

test.each([
  { button: 'Keep them for a day', forHours: 24, copies: { isOn: false, untilMs: null } },
  { button: 'Always keep them', forHours: 'always', copies: { isOn: false, untilMs: null } },
  { button: 'Stop', forHours: null, copies: { isOn: true, untilMs: 1_800_000_900_000 } },
])('it changes the copies of requests when you press $button', async (row) => {
  const ctx = setupTest({ copies: row.copies });

  const button = await ctx.page.findByRole('button', { name: row.button });

  await ctx.user.click(button);

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.keep-copies', input: { forHours: row.forHours } },
  ]);
});

test.each([
  { button: 'Stop and delete the copies', copies: { isOn: true, untilMs: null } },
  { button: 'Delete the copies', copies: { isOn: false, untilMs: null } },
])('it deletes the copies of requests once you confirm $button', async (row) => {
  const ctx = setupTest({ copies: row.copies });

  const open = await ctx.page.findByRole('button', { name: row.button });

  await ctx.user.click(open);

  const before = ctx.readPresses();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Delete them' }));
  await ctx.page.findByRole('button', { name: row.button });

  expect({ before, after: ctx.readPresses() }).toStrictEqual({
    before: [],
    after: [{ operation: 'models.keep-copies', input: { forHours: null, drop: true } }],
  });
});

test('it deletes no copies when you press Keep', async () => {
  const ctx = setupTest({ copies: { isOn: true, untilMs: null } });

  const open = await ctx.page.findByRole('button', { name: 'Stop and delete the copies' });

  await ctx.user.click(open);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  expect(ctx.page.queryByRole('button', { name: 'Delete them' })).toBeNull();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it offers no copies where the deployment keeps none', async () => {
  const ctx = setupTest({ copies: null });

  await ctx.page.findByRole('form', { name: 'Conversation' });

  expect(ctx.page.queryByRole('heading', { name: 'Copies of requests' })).toBeNull();
});

test('it offers no form for a model at a provider that this release lacks', async () => {
  const ctx = setupTest({
    providers: [buildMockProvider({ connect: 'none', asks: null, models: [] })],
  });

  await ctx.page.findByRole('listitem', { name: 'The orchard' });

  expect(ctx.page.queryByText('Add a model')).toBeNull();
});
