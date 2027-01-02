import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { modelsModule } from './models-module.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest(path: string, read: Partial<ModelsRead>) {
  const models: ModelsRead = {
    providers: [buildMockProvider()],
    connections: [],
    conversation: { choice: null, waiting: null },
    small: null,
    agentModels: {},
    contextWindows: { conversation: null },
    copies: null,
    issues: [],
    ...read,
  };

  const stub = buildStubNixie({
    'models.read': models,
    'models.read-sign-in': null,
    'models.connect': { connectionID: 'grove', pending: false },
    'models.allow': null,
    'models.revoke': null,
    'models.replace': null,
    'models.disconnect': true,
    'models.choose': null,
    'models.set-model': null,
    'models.keep-copies': { isOn: true, untilMs: null },
  });

  return {
    stub,
    models,
    user: userEvent.setup(),
    page: renderLivePages({ module: modelsModule, path, stub }),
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

test('it connects the named account before granting the checked use and choosing a model', async () => {
  const ctx = setupTest('/model-providers', {});

  const button = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(button);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'garden-key');
  await ctx.user.selectOptions(ctx.page.getByLabelText('Conversation model'), 'Pear 1');

  const allow = ctx.page.getByRole('checkbox', { name: 'Allow conversation' });

  expect(allow).not.toBeChecked();

  await ctx.user.click(allow);

  ctx.stub.updateValue('models.read', { ...ctx.models, connections: [buildMockConnection()] });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([
      {
        operation: 'models.connect',
        input: { provider: 'orchard', label: 'Grove', key: 'garden-key' },
      },
      { operation: 'models.allow', input: { connectionID: 'grove', purpose: 'conversation' } },
      {
        operation: 'models.choose',
        input: { conversation: { connectionID: 'grove', provider: 'orchard', model: 'pear-1' } },
      },
    ]);
  });
});

test('it stops setup at a refused permission, shows what succeeded and retries only the remaining step', async () => {
  const ctx = setupTest('/model-providers', {});

  const button = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(button);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'garden-key');
  await ctx.user.click(ctx.page.getByRole('checkbox', { name: 'Allow conversation' }));

  ctx.stub.updateValue('models.read', { ...ctx.models, connections: [buildMockConnection()] });
  ctx.stub.updateResult('models.allow', { kind: 'stopped', hasBegun: false });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  const retry = await ctx.page.findByRole('button', { name: 'Try this step again' });

  expect(ctx.page.getByRole('alert').textContent).toContain('Grove connected.');

  ctx.stub.updateValue('models.allow', null);

  await ctx.user.click(retry);

  await waitFor(() => {
    expect(ctx.readPresses().map((one) => one.operation)).toStrictEqual([
      'models.connect',
      'models.allow',
      'models.allow',
    ]);
  });
});

test('it skips the account picker for an injected model without a credential', async () => {
  const ctx = setupTest('/models', {
    providers: [buildMockProvider({ connect: 'none', asks: null, purposes: [] })],
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  expect(form.getByLabelText('Model')).toHaveDisplayValue('Pear 1');
  expect(form.queryByLabelText('Account')).toBeNull();
});

test('it saves a choice on a second account for the same model without enabling it', async () => {
  const ctx = setupTest('/models', {
    connections: [
      buildMockConnection({ permissions: ['conversation'] }),
      buildMockConnection({ connectionID: 'willows', label: 'Willows' }),
    ],
    conversation: {
      choice: {
        provider: 'orchard',
        connectionID: 'grove',
        model: 'pear-1',
        effort: 'high',
        cacheFor: 'hour',
      },
      waiting: null,
    },
  });

  const section = await ctx.page.findByRole('form', { name: 'Conversation' });

  const form = within(section);

  await ctx.user.selectOptions(form.getByLabelText('Account'), 'willows');

  expect(form.getByText(/Allow conversation for Willows/u)).toBeVisible();

  await ctx.user.click(form.getByRole('button', { name: 'Use it' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.choose',
      input: {
        conversation: {
          provider: 'orchard',
          connectionID: 'willows',
          model: 'pear-1',
          effort: 'high',
        },
      },
    },
  ]);
});

test('it rotates one account only with its displayed revision and explicit same-account confirmation', async () => {
  const ctx = setupTest('/models', {
    connections: [buildMockConnection({ revision: 7, permissions: ['conversation'] })],
  });

  const button = await ctx.page.findByRole('button', { name: 'Replace the key' });

  await ctx.user.click(button);
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'grove-next');

  const save = ctx.page.getByRole('button', { name: 'Save the key' });

  expect(save).toBeDisabled();

  await ctx.user.click(ctx.page.getByRole('checkbox', { name: /same account/u }));
  await ctx.user.click(save);

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.replace',
      input: { connectionID: 'grove', expectedRevision: 7, sameAccount: true, key: 'grove-next' },
    },
  ]);
});

test('it turns off only the named permission and leaves the selected account visible', async () => {
  const ctx = setupTest('/models', {
    connections: [
      buildMockConnection({
        permissions: ['conversation'],
        choices: [{ purpose: 'conversation', name: 'Conversation', model: 'pear-1', rates: [] }],
      }),
    ],
  });

  const section = await ctx.page.findByRole('region', { name: 'Grove' });

  const account = within(section);

  expect(account.getByText(/orchard.test/u)).toBeVisible();
  expect(account.getByText(/\$2 in and \$10 out/u)).toBeVisible();

  await ctx.user.click(account.getByRole('button', { name: 'Stop conversation' }));

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.revoke', input: { connectionID: 'grove', purpose: 'conversation' } },
  ]);
});

test.each([
  { models: [], warning: 'The first refresh failed.' },
  { models: ['stem'], warning: 'Using the last list for pictures.' },
])('it explains a failed refresh with the saved models $models', async (row) => {
  const ctx = setupTest('/models', {
    connections: [
      buildMockConnection({
        catalogues: [{ purpose: 'pictures', isStale: true, models: row.models }],
      }),
    ],
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent(row.warning);
});

test('it takes you from model choices to first-time setup and back', async () => {
  const ctx = setupTest('/models', {});

  await ctx.page.findByText(
    'Open Model providers to connect one, then choose a model for your conversation.',
  );

  const setup = ctx.page.getByRole('link', { name: 'Model providers' });

  expect(ctx.page.queryByRole('button', { name: 'Connect' })).toBeNull();

  await ctx.user.click(setup);
  await ctx.page.findByRole('button', { name: 'Connect' });

  expect(ctx.page.router.state.location.pathname).toBe('/model-providers');
  expect(ctx.page.queryByRole('form', { name: 'Conversation' })).toBeNull();

  await ctx.user.click(ctx.page.getByRole('link', { name: 'Back to models' }));
  await ctx.page.findByRole('form', { name: 'Conversation' });

  expect(ctx.page.router.state.location.pathname).toBe('/models');
});

test('it sends the pasted key with its last day, then takes the key off the page', async () => {
  const ctx = setupTest('/model-providers', {});

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.type(ctx.page.getByLabelText(/^Last day/u), '2027-09-01');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));
  await ctx.page.findByRole('button', { name: 'Connect' });

  expect([ctx.readPresses(), ctx.page.queryByLabelText('Key')]).toStrictEqual([
    [
      {
        operation: 'models.connect',
        input: {
          provider: 'orchard',
          label: 'Grove',
          key: 'a-key-to-paste',
          lastDay: '2027-09-01',
        },
      },
    ],
    null,
  ]);
});

test('it sends a key again under its ID after no answer, and another key under a new one', async () => {
  const ctx = setupTest('/model-providers', {});
  const gate = ctx.stub.hold('models.connect');

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');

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
  const ctx = setupTest('/model-providers', {});

  ctx.stub.updateResult('models.connect', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the key' }));

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe(
    'The key was not saved. You closed the passkey sheet, so nothing changed.',
  );

  expect(ctx.page.getByLabelText('Key')).toHaveValue('a-key-to-paste');
});

test('it warns before it saves a key for a place on plain http', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ isPlainHTTP: true })],
  });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');

  const warning = ctx.page.getByRole('note');

  expect(warning.textContent).toBe('Anyone on your network can read this key.');
});

test('it shows the address and the code of a sign-in once nixie has them', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null })],
    connections: [
      buildMockConnection({
        state: 'not-connected',
        revision: 0,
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

test('it waits for the new account to finish sign-in even when another account at that provider is ready', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null })],
    connections: [buildMockConnection({ label: 'Windbreak', connectionID: 'windbreak' })],
  });

  ctx.stub.updateValue('models.connect', { connectionID: 'grove', pending: true });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.click(ctx.page.getByRole('checkbox', { name: 'Allow conversation' }));

  ctx.stub.updateValue('models.read', {
    ...ctx.models,
    connections: [
      ...ctx.models.connections,
      buildMockConnection({
        state: 'not-connected',
        signIn: { state: 'waiting', endsAtMs: 1_900_000_000_000, reason: null },
      }),
    ],
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Get a code' }));
  await ctx.page.findByText(/Waiting for sign-in/u);

  expect(ctx.page.getByText(/Keep this page open/u)).toHaveTextContent('finish setup');

  await waitFor(() => {
    expect(
      ctx.stub.calls
        .filter((call) => call.operation === 'models.read-sign-in')
        .map((call) => call.input),
    ).toStrictEqual([{ connectionID: 'grove' }]);
  });

  expect(ctx.readPresses().map((item) => item.operation)).toStrictEqual(['models.connect']);

  ctx.stub.updateValue('models.read', {
    ...ctx.models,
    connections: [...ctx.models.connections, buildMockConnection()],
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await waitFor(() => {
    expect(ctx.readPresses().at(-1)).toStrictEqual({
      operation: 'models.allow',
      input: { connectionID: 'grove', purpose: 'conversation' },
    });
  });
});

test('it starts a sign-in with no key when you press Connect', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null })],
  });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Get a code' }));

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.connect', input: { provider: 'orchard', label: 'Grove' } },
  ]);
});

test('it says why a sign-in failed, and offers to connect again', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null })],
    connections: [
      buildMockConnection({
        state: 'not-connected',
        revision: 0,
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
  const ctx = setupTest('/model-providers', {
    connections: [buildMockConnection()],
  });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  ctx.stub.updateValue('models.read', { ...ctx.models, connections: [] });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect it' }));

  const status = await ctx.page.findByRole('status');

  expect(status.textContent).toBe(
    'Grove disconnected. End the key at The orchard if you no longer need it.',
  );
});

test('it chooses the model you pick for the conversation, at its usual effort', async () => {
  const ctx = setupTest('/models', {});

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
  const ctx = setupTest('/models', {
    providers: [
      buildMockProvider(),
      buildMockProvider({
        id: 'meadow',
        name: 'The meadow',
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

test('it shows why the conversation waits', async () => {
  const ctx = setupTest('/models', {
    conversation: {
      choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
      waiting: 'The orchard isn’t connected.',
    },
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe('The orchard isn’t connected.');
});

test('it keeps the cache for an hour, and pins the one provider behind the model', async () => {
  const ctx = setupTest('/models', {
    providers: [buildMockProvider({ models: [buildMockModel({ canPinUpstream: true })] })],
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
  const ctx = setupTest('/models', {
    providers: [buildMockProvider()],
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

test('it saves a model that agents can choose', async () => {
  const ctx = setupTest('/models', {});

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

test('it saves over no model for agents that has the name already', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
      careful: {
        choice: { provider: 'orchard', model: 'pear-1', effort: 'medium' },
        about: 'For a plan.',
        waiting: null,
      },
    },
  });

  const add = await ctx.page.findByRole('button', { name: 'Add a model for agents' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model for agents' }));

  await ctx.user.type(form.getByLabelText(/^Name/u), 'careful');
  await ctx.user.selectOptions(form.getByLabelText('Model'), 'Pear 1');
  await ctx.user.type(form.getByLabelText(/^What it is for/u), 'For a review.');

  expect([
    form.getByRole('alert').textContent,
    form.getByRole('button', { name: 'Save it' }).hasAttribute('disabled'),
  ]).toStrictEqual(['There is a model named careful already. Change that one.', true]);
});

test('it changes what a model for agents is for, and keeps the rest', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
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
          agentModels: {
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

test('it says that a thread using the model waits before you remove it', async () => {
  const ctx = setupTest('/models', {
    agentModels: {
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
    text: expect.stringContaining('Any thread using it waits'),
    presses: [{ operation: 'models.choose', input: { agentModels: { careful: null } } }],
  });
});

test('it adds a model that the list lacks, with the usual effort first', async () => {
  const ctx = setupTest('/model-providers', {});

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
  const ctx = setupTest('/model-providers', {});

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
  const ctx = setupTest('/model-providers', {});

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
  const ctx = setupTest('/model-providers', {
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
  const ctx = setupTest('/model-providers', {
    connections: [buildMockConnection()],
    agentModels: {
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
  await ctx.user.click(ctx.page.getByRole('link', { name: 'Back to models' }));
  await ctx.page.findByRole('heading', { name: 'Models' });
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Add a model for agents' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Change careful' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Remove careful' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it loads the models again when you press the button after a failed read', async () => {
  const ctx = setupTest('/model-providers', {});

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
  const ctx = setupTest('/models', { copies: row.copies });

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
  const ctx = setupTest('/models', { copies: row.copies });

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
  const ctx = setupTest('/models', { copies: { isOn: true, untilMs: null } });

  const open = await ctx.page.findByRole('button', { name: 'Stop and delete the copies' });

  await ctx.user.click(open);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  expect(ctx.page.queryByRole('button', { name: 'Delete them' })).toBeNull();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it offers no copies where the deployment keeps none', async () => {
  const ctx = setupTest('/models', { copies: null });

  await ctx.page.findByRole('form', { name: 'Conversation' });

  expect(ctx.page.queryByRole('heading', { name: 'Copies of requests' })).toBeNull();
});

test('it offers no form for a model at a provider that this release lacks', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'none', asks: null, models: [] })],
  });

  await ctx.page.findByRole('listitem', { name: 'The orchard' });

  expect(ctx.page.queryByText('Add a model')).toBeNull();
});

test('it filters a provider’s prices by model ID and keeps the add form within reach', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [
      buildMockProvider({
        models: [
          buildMockModel(),
          buildMockModel({ id: 'plum-2', name: 'Purple fruit', prices: null }),
        ],
      }),
    ],
  });

  const prices = await ctx.page.findByText('Models and prices');

  await ctx.user.click(prices);

  const filter = ctx.page.getByRole('searchbox', { name: 'Find a model at The orchard' });

  await ctx.user.type(filter, 'PLUM');

  expect(ctx.page.getByText('Purple fruit')).toBeVisible();
  expect(ctx.page.queryByText('Pear 1')).toBeNull();
  expect(ctx.page.getByText('Unknown')).toBeVisible();

  await ctx.user.type(filter, 'x');

  expect(ctx.page.getByText('No matching models.')).toBeVisible();
  expect(ctx.page.getByRole('button', { name: 'Add a model to The orchard' })).toBeVisible();

  await ctx.user.clear(filter);

  expect(ctx.page.getByText('$2')).toBeVisible();
  expect(ctx.page.getByText('$10')).toBeVisible();
});
