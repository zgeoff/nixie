import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { WebModule } from '../../system/modules/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { modelsModule } from './models-module.ts';
import { buildMockConnection } from './test-utils/build-mock-connection.ts';
import { buildMockModel } from './test-utils/build-mock-model.ts';
import { buildMockProvider } from './test-utils/build-mock-provider.ts';
import type { ModelsRead } from './types.ts';

function setupTest(
  path: string,
  read: Partial<ModelsRead>,
  alongside: readonly WebModule<string>[] = [],
) {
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

  const user = userEvent.setup();
  const page = renderLivePages({ module: modelsModule, alongside, path, stub });

  return {
    stub,
    models,
    asked: {
      kind: 'asked',
      actionID: 'action-7',
      questionID: 'question-7',
      shortID: 'q7',
    } as const,
    user,
    page,

    // Fills in the second step of Connect. null for a provider that takes a code.
    openSignIn: async (label: string, key: string | null) => {
      const connect = await page.findByRole('button', { name: 'Connect' });

      await user.click(connect);
      await user.click(page.getByRole('button', { name: 'The orchard' }));
      await user.type(page.getByLabelText('Account name'), label);

      if (key !== null) {
        await user.type(page.getByLabelText('API key'), key);
      }
    },
    submitSignIn: (name: string) =>
      user.click(
        within(page.getByRole('dialog', { name: 'Connect The orchard' })).getByRole('button', {
          name,
        }),
      ),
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

test('it connects the named account before it allows the ticked use and chooses a model', async () => {
  const ctx = setupTest('/model-providers', {});

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'The orchard' }));
  await ctx.user.type(ctx.page.getByLabelText('Account name'), 'Grove');
  await ctx.user.type(ctx.page.getByLabelText('API key'), 'garden-key');

  ctx.stub.updateValue('models.read', { ...ctx.models, connections: [buildMockConnection()] });

  const signIn = within(ctx.page.getByRole('dialog', { name: 'Connect The orchard' }));

  await ctx.user.click(signIn.getByRole('button', { name: 'Connect' }));

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  expect(allow).not.toBeChecked();

  await ctx.user.click(allow);
  await ctx.user.selectOptions(ctx.page.getByLabelText('Conversation model'), 'Pear 1');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByText('Grove is connected.');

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

test('it reads what a use sends with the box that allows it', async () => {
  const ctx = setupTest('/model-providers', {});

  await ctx.openSignIn('Grove', 'garden-key');
  await ctx.submitSignIn('Connect');

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  expect(allow).toHaveAccessibleDescription(
    'Send the conversation and attachments. https://orchard.test',
  );
});

test('it allows nothing when you skip the uses', async () => {
  const ctx = setupTest('/model-providers', {});

  await ctx.openSignIn('Grove', 'garden-key');
  await ctx.submitSignIn('Connect');

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  await ctx.user.click(allow);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Skip' }));

  expect(ctx.page.getByText('Grove is connected.')).toBeVisible();
  expect(ctx.readPresses().map((press) => press.operation)).toStrictEqual(['models.connect']);
});

test('it stops setup at a refused permission, shows what succeeded and retries only the remaining step', async () => {
  const ctx = setupTest('/model-providers', {});

  ctx.stub.updateResult('models.allow', {
    kind: 'failed',
    actionID: 'action-3',
    reason: 'no room',
  });

  await ctx.openSignIn('Grove', 'garden-key');
  await ctx.submitSignIn('Connect');

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  await ctx.user.click(allow);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));

  const retry = await ctx.page.findByRole('button', { name: 'Try this step again' });

  expect(ctx.page.getByRole('alert')).toHaveTextContent('Grove is connected.');

  ctx.stub.updateValue('models.allow', null);

  await ctx.user.click(retry);
  await ctx.page.findByText('Grove is connected.');

  expect(ctx.readPresses().map((one) => one.operation)).toStrictEqual([
    'models.connect',
    'models.allow',
    'models.allow',
  ]);
});

test('it goes on past a use that waits for your approval, and links to the approval', async () => {
  const ctx = setupTest('/model-providers', {});

  ctx.stub.updateResult('models.allow', ctx.asked);

  await ctx.openSignIn('Grove', 'garden-key');
  await ctx.submitSignIn('Connect');

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  await ctx.user.click(allow);
  await ctx.user.selectOptions(ctx.page.getByLabelText('Conversation model'), 'Pear 1');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByRole('button', { name: 'Close' });

  const link = ctx.page.getByRole('link', { name: 'your approval' });

  expect(link).toHaveAttribute('href', '/approvals/question-7');

  expect(ctx.readPresses().map((press) => press.operation)).toStrictEqual([
    'models.connect',
    'models.allow',
    'models.choose',
  ]);
});

test('it ends on a link to the approval when connecting itself needs one', async () => {
  const ctx = setupTest('/model-providers', {});

  ctx.stub.updateResult('models.connect', ctx.asked);

  await ctx.openSignIn('Grove', 'garden-key');
  await ctx.submitSignIn('Connect');

  const link = await ctx.page.findByRole('link', { name: 'your approval' });

  expect(link).toHaveAttribute('href', '/approvals/question-7');
  expect(ctx.page.queryByLabelText('API key')).toBeNull();
  expect(ctx.page.queryByRole('checkbox')).toBeNull();
});

test('it takes you from the models to their providers and back', async () => {
  const ctx = setupTest('/models', {});

  const setup = await ctx.page.findByRole('link', { name: 'Model providers' });

  expect(ctx.page.queryByRole('button', { name: 'Connect' })).toBeNull();

  await ctx.user.click(setup);
  await ctx.page.findByRole('button', { name: 'Connect' });

  expect(ctx.page.router.state.location.pathname).toBe('/model-providers');
  expect(ctx.page.queryByRole('form', { name: 'Conversation' })).toBeNull();

  await ctx.user.click(ctx.page.getByRole('link', { name: 'Models' }));
  await ctx.page.findByRole('form', { name: 'Conversation' });

  expect(ctx.page.router.state.location.pathname).toBe('/models');
});

test('it sends the pasted key with its last day, then takes the key off the page', async () => {
  const ctx = setupTest('/model-providers', {});

  await ctx.openSignIn('Grove', 'a-key-to-paste');
  await ctx.user.type(ctx.page.getByLabelText('Expires'), '2027-09-01');
  await ctx.submitSignIn('Connect');
  await ctx.page.findByRole('button', { name: 'Skip' });

  expect([ctx.readPresses(), ctx.page.queryByLabelText('API key')]).toStrictEqual([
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

test('it connects no key that expired before today, and takes one that expires today', async () => {
  const ctx = setupTest('/model-providers', {});

  const today = new Date(1_800_000_000_000).toISOString().slice(0, 10);

  await ctx.openSignIn('Grove', 'a-key-to-paste');

  const expires = ctx.page.getByLabelText('Expires');

  const connect = within(ctx.page.getByRole('dialog', { name: 'Connect The orchard' })).getByRole(
    'button',
    { name: 'Connect' },
  );

  await ctx.user.type(expires, '2020-09-01');

  expect(expires).toBeInvalid();
  expect(expires).toHaveAccessibleDescription(/This day is over/u);
  expect(connect).toBeDisabled();

  await ctx.user.clear(expires);
  await ctx.user.type(expires, today);

  expect(expires).toBeValid();
  expect(connect).toBeEnabled();
});

test('it forgets what you typed once the dialog closes', async () => {
  const ctx = setupTest('/model-providers', {});

  await ctx.openSignIn('Grove', 'a-key-to-paste');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'The orchard' }));

  expect(ctx.page.getByLabelText('Account name')).toHaveValue('');
  expect(ctx.page.getByLabelText('API key')).toHaveValue('');
});

test('it keeps the account as you typed it until nixie answers', async () => {
  const ctx = setupTest('/model-providers', {});
  const gate = ctx.stub.hold('models.connect');

  await ctx.openSignIn('Grove', 'a-key-to-paste');
  await ctx.submitSignIn('Connect');
  await ctx.page.findByRole('button', { name: 'Connecting…' });

  expect(ctx.page.getByLabelText('Account name')).toBeDisabled();
  expect(ctx.page.getByLabelText('API key')).toBeDisabled();
  expect(ctx.page.getByLabelText('Expires')).toBeDisabled();
  expect(ctx.page.getByRole('button', { name: 'Cancel' })).toBeDisabled();

  gate.resolve();

  const skip = await ctx.page.findByRole('button', { name: 'Skip' });

  expect(skip).toBeVisible();
});

test('it sends a key again under its ID after no answer, and another key under a new one', async () => {
  const ctx = setupTest('/model-providers', {});
  const gate = ctx.stub.hold('models.connect');

  await ctx.openSignIn('Grove', 'first-key-to-paste');
  await ctx.submitSignIn('Connect');

  // nixie may have kept the first key, and keeps that answer from a locked browser
  gate.reject(new ORPCError('SESSION_LOCKED'));

  await ctx.page.findByRole('alert');
  await ctx.submitSignIn('Connect');

  await waitFor(() => {
    expect(ctx.readPresses()).toHaveLength(2);
  });

  await ctx.page.findByRole('alert');

  const key = ctx.page.getByLabelText('API key');

  await ctx.user.clear(key);
  await ctx.user.type(key, 'other-key-to-paste');

  ctx.stub.release('models.connect');

  await ctx.submitSignIn('Connect');
  await ctx.page.findByRole('button', { name: 'Skip' });

  const ids = ctx.readPressIDs();
  const first = ids[0] ?? 'no press';

  expect({ ids, kinds: new Set(ids).size }).toStrictEqual({
    ids: [expect.toBeString(), first, expect.toBeString()],
    kinds: 2,
  });
});

test('it takes a new ID for a key that you paste again after Cancel', async () => {
  const ctx = setupTest('/model-providers', {});

  ctx.stub.updateResult('models.connect', { kind: 'stopped', hasBegun: false });

  await ctx.openSignIn('Grove', 'a-key-to-paste');
  await ctx.submitSignIn('Connect');
  await ctx.page.findByRole('alert');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.openSignIn('Grove', 'a-key-to-paste');
  await ctx.submitSignIn('Connect');
  await ctx.page.findByRole('alert');

  expect(new Set(ctx.readPressIDs())).toHaveProperty('size', 2);
});

test('it saves no key, and keeps what you pasted, when you close the passkey sheet', async () => {
  const ctx = setupTest('/model-providers', {});

  ctx.stub.updateResult('models.connect', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  await ctx.openSignIn('Grove', 'a-key-to-paste');
  await ctx.submitSignIn('Connect');

  const alert = await ctx.page.findByRole('alert');

  expect(alert.textContent).toBe(
    'The account was not connected. You closed the passkey sheet, so nothing changed.',
  );

  expect(ctx.page.getByLabelText('API key')).toHaveValue('a-key-to-paste');
});

test('it warns before it saves a key for a place on plain http', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ isPlainHTTP: true })],
  });

  await ctx.openSignIn('Grove', 'a-key-to-paste');

  expect(ctx.page.getByRole('note')).toHaveTextContent(
    'Anyone on your network can read this API key.',
  );
});

test('it asks for the credential by the provider’s own word', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ credentialName: 'token' })],
  });

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'The orchard' }));

  expect(ctx.page.getByLabelText('Token')).toHaveAccessibleDescription(
    'Paste the key of the orchard.',
  );
});

test('it shows the address and the code of a sign-in on the account’s view', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    providers: [buildMockProvider({ connect: 'code', asks: null, credentialName: null })],
    connections: [
      buildMockConnection({
        state: 'not-connected',
        revision: 0,
        signIn: { state: 'waiting', endsAtMs: 1_900_000_000_000, reason: null },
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

test('it retries a failed code read without starting another sign-in', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    providers: [buildMockProvider({ connect: 'code', asks: null, credentialName: null })],
    connections: [
      buildMockConnection({
        state: 'not-connected',
        signIn: { state: 'waiting', endsAtMs: 1_900_000_000_000, reason: null },
      }),
    ],
  });

  const gate = ctx.stub.hold('models.read-sign-in');

  await ctx.page.findByText('Asking The orchard for a code…');

  gate.reject(new ORPCError('STOPPED'));

  const again = await ctx.page.findByRole('button', { name: 'Try again' });

  ctx.stub.release('models.read-sign-in');

  ctx.stub.updateValue('models.read-sign-in', {
    address: 'https://sign-in.test/device',
    code: 'LEAF-871',
    endsAtMs: 120_000,
  });

  await ctx.user.click(again);

  const code = await ctx.page.findByText('LEAF-871');

  expect(code).toBeVisible();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it waits for the new account to finish sign-in even when another account at that provider is ready', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null, credentialName: null })],
    connections: [buildMockConnection({ label: 'Windbreak', connectionID: 'windbreak' })],
  });

  ctx.stub.updateValue('models.connect', { connectionID: 'grove', pending: true });

  await ctx.openSignIn('Grove', null);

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

  await ctx.submitSignIn('Get a code');

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  await ctx.user.click(allow);
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save' }));
  await ctx.page.findByText(/Waiting for the sign-in to Grove/u);

  expect(
    ctx.stub.calls
      .filter((call) => call.operation === 'models.read-sign-in')
      .map((call) => call.input)
      .at(-1),
  ).toStrictEqual({ connectionID: 'grove' });

  expect(ctx.readPresses().map((item) => item.operation)).toStrictEqual(['models.connect']);

  // The choices outlive the dialog, and the page still makes them.
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Close' }));

  expect(ctx.page.queryByRole('dialog')).toBeNull();
  expect(ctx.page.getByText(/Keep this page open/u)).toBeVisible();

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

test('it allows nothing ticked but not saved when you close the dialog on a waiting code', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null, credentialName: null })],
  });

  ctx.stub.updateValue('models.connect', { connectionID: 'grove', pending: true });

  await ctx.openSignIn('Grove', null);
  await ctx.submitSignIn('Get a code');

  const allow = await ctx.page.findByRole('checkbox', { name: 'Allow conversation' });

  await ctx.user.click(allow);

  ctx.stub.updateValue('models.read', { ...ctx.models, connections: [buildMockConnection()] });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Close' }));

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await ctx.page.findByRole('link', { name: 'Grove' });

  expect(ctx.page.queryByText(/Keep this page open/u)).toBeNull();
  expect(ctx.readPresses().map((item) => item.operation)).toStrictEqual(['models.connect']);
});

test('it starts a sign-in with no key when the provider takes a code', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'code', asks: null, credentialName: null })],
  });

  await ctx.openSignIn('Grove', null);
  await ctx.submitSignIn('Get a code');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.connect', input: { provider: 'orchard', label: 'Grove' } },
  ]);
});

test('it says why a sign-in failed, and offers to sign in again', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    providers: [buildMockProvider({ connect: 'code', asks: null, credentialName: null })],
    connections: [
      buildMockConnection({
        state: 'not-connected',
        revision: 0,
        signIn: { state: 'failed', endsAtMs: null, reason: 'The orchard takes no codes now.' },
      }),
    ],
  });

  const alert = await ctx.page.findByRole('alert');

  expect(alert).toHaveTextContent('The sign-in did not finish. The orchard takes no codes now.');
  expect(ctx.page.getByRole('button', { name: 'Sign in again' })).toBeVisible();
});

test('it goes back to the list once an account is disconnected', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [buildMockConnection()],
  });

  const disconnect = await ctx.page.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  ctx.stub.updateValue('models.read', { ...ctx.models, connections: [] });

  const question = within(ctx.page.getByRole('dialog', { name: 'Disconnect Grove?' }));

  await ctx.user.click(question.getByRole('button', { name: 'Disconnect' }));

  const status = await ctx.page.findByText('Grove is disconnected.');

  expect(status).toBeVisible();
  expect(ctx.page.router.state.location.search).toStrictEqual({});

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.disconnect', input: { connectionID: 'grove' } },
  ]);
});

test.each([
  {
    title: 'what a stop ends now',
    ends: 'the pond pump',
    beside: 'Turning it off ends the pond pump. ',
    before: ' It also ends the pond pump.',
  },
  { title: 'nothing more when a stop ends nothing', ends: null, beside: '', before: '' },
])('it says beside the switch and before you disconnect $title', async (row) => {
  const ctx = setupTest(
    '/model-providers?account=grove',
    { connections: [buildMockConnection({ permissions: ['conversation'] })] },
    [
      {
        name: 'pond',
        accountUse: {
          purpose: 'conversation',
          read: 'models.read',
          event: 'pond.changed',
          change: 'models.choose',
          choose: () => Promise.reject(new Error('the pond has no model')),
          describeStop: () => Promise.resolve(row.ends),
        },
      },
    ],
  );

  const use = await ctx.page.findByRole('switch', { name: 'Conversation' });

  await waitFor(() => {
    expect(use).toHaveAccessibleDescription(
      `${row.beside}Send the conversation and attachments. https://orchard.test`,
    );
  });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect' }));

  expect(ctx.page.getByRole('dialog', { name: 'Disconnect Grove?' })).toHaveAccessibleDescription(
    `You can’t undo this. It stops every use of the account and every request that waits for it. Each model that ran on it needs another account.${row.before}`,
  );
});

test('it rotates one account only with its displayed revision and explicit same-account confirmation', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [buildMockConnection({ revision: 7, permissions: ['conversation'] })],
  });

  const button = await ctx.page.findByRole('button', { name: 'Replace the API key' });

  await ctx.user.click(button);
  await ctx.user.type(ctx.page.getByLabelText('API key'), 'grove-next');

  const save = ctx.page.getByRole('button', { name: 'Replace' });

  expect(save).toBeDisabled();

  await ctx.user.click(ctx.page.getByRole('checkbox', { name: 'This is the same account' }));
  await ctx.user.click(save);

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'models.replace',
      input: { connectionID: 'grove', expectedRevision: 7, sameAccount: true, key: 'grove-next' },
    },
  ]);
});

test('it asks again whether it is the same account when the account changed meanwhile', async () => {
  const account = buildMockConnection({ revision: 7, permissions: ['conversation'] });
  const ctx = setupTest('/model-providers?account=grove', { connections: [account] });

  const button = await ctx.page.findByRole('button', { name: 'Replace the API key' });

  await ctx.user.click(button);
  await ctx.user.type(ctx.page.getByLabelText('API key'), 'grove-next');

  const tick = ctx.page.getByRole('checkbox', { name: 'This is the same account' });

  await ctx.user.click(tick);

  ctx.stub.updateValue('models.read', {
    ...ctx.models,
    connections: [{ ...account, revision: 8 }],
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await waitFor(() => {
    expect(tick).not.toBeChecked();
  });

  expect(ctx.page.getByRole('button', { name: 'Replace' })).toBeDisabled();
});

test('it turns off only the named use and shows what it sends and costs', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [
      buildMockConnection({
        permissions: ['conversation'],
        choices: [{ purpose: 'conversation', name: 'Conversation', model: 'pear-1', rates: [] }],
      }),
    ],
  });

  const use = await ctx.page.findByRole('switch', { name: 'Conversation' });

  expect(use).toBeChecked();

  expect(use).toHaveAccessibleDescription(
    'Send the conversation and attachments. https://orchard.test',
  );

  expect(ctx.page.getByText(/\$2 in and \$10 out/u)).toBeVisible();

  await ctx.user.click(use);

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.revoke', input: { connectionID: 'grove', purpose: 'conversation' } },
  ]);
});

test('it moves the switch of a use only once nixie answers', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [buildMockConnection()],
  });

  const gate = ctx.stub.hold('models.allow');

  const use = await ctx.page.findByRole('switch', { name: 'Conversation' });

  await ctx.user.click(use);

  expect(use).not.toBeChecked();
  expect(use).toHaveAttribute('aria-disabled', 'true');

  ctx.stub.updateValue('models.read', {
    ...ctx.models,
    connections: [buildMockConnection({ permissions: ['conversation'] })],
  });

  gate.resolve();

  await waitFor(() => {
    expect(use).toBeChecked();
  });

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'models.allow', input: { connectionID: 'grove', purpose: 'conversation' } },
  ]);
});

test('it leaves the switch off and links to the approval that turning it on waits for', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [buildMockConnection()],
  });

  ctx.stub.updateResult('models.allow', ctx.asked);

  const use = await ctx.page.findByRole('switch', { name: 'Conversation' });

  await ctx.user.click(use);

  const link = await ctx.page.findByRole('link', { name: 'your approval' });

  expect(link).toHaveAttribute('href', '/approvals/question-7');
  expect(use).not.toBeChecked();
});

test('it turns no use on for an account that is not connected', async () => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [buildMockConnection({ state: 'key-refused' })],
  });

  const use = await ctx.page.findByRole('switch', { name: 'Conversation' });

  expect(use).toBeDisabled();
  expect(ctx.page.getByText(/The orchard refused this API key/u)).toBeVisible();
});

test.each([
  { models: [], warning: 'so it uses the built-in one' },
  { models: ['stem'], warning: 'so it uses the last one' },
])('it explains a failed refresh with the saved models $models', async (row) => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [
      buildMockConnection({
        catalogues: [{ purpose: 'pictures', isStale: true, models: row.models }],
      }),
    ],
  });

  const warning = await ctx.page.findByText(new RegExp(row.warning, 'u'));

  expect(warning).toBeVisible();
});

test.each([
  { path: '/model-providers?account=gone', text: 'nixie has no such account any more.' },
  {
    path: '/model-providers?provider=gone',
    text: 'This nixie has no such provider any more.',
  },
])('it says what is gone at $path, and links back to the list', async (row) => {
  const ctx = setupTest(row.path, {});

  const words = await ctx.page.findByText(row.text);

  expect(words).toBeVisible();

  expect(ctx.page.getByRole('link', { name: 'Model providers' })).toHaveAttribute(
    'href',
    '/model-providers',
  );
});

test('it opens the account when the address names a provider too', async () => {
  const ctx = setupTest('/model-providers?provider=orchard&account=grove', {
    connections: [buildMockConnection()],
  });

  const heading = await ctx.page.findByRole('heading', { level: 1, name: 'Grove' });

  expect(heading).toBeVisible();
});

test('it lists the models of a use that have no known size or price by name', async () => {
  const pictures = {
    id: 'pictures',
    origin: 'https://orchard.test',
    disclosure: 'Send the words of a picture.',
    allowOperation: 'models.allow',
    models: ['brush-1', 'brush-2'],
  };

  const ctx = setupTest('/model-providers?provider=orchard', {
    providers: [buildMockProvider({ models: [], purposes: [pictures] })],
  });

  const list = await ctx.page.findByRole('list', { name: 'Pictures' });

  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual(['brush-1', 'brush-2']);
});

test('it adds a model that the list lacks, with the usual effort first', async () => {
  const ctx = setupTest('/model-providers?provider=orchard', {});

  const add = await ctx.page.findByRole('button', { name: 'Add a model to The orchard' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.type(form.getByLabelText(/^ID/u), ' thistle-2 ');
  await ctx.user.type(form.getByLabelText('Context window'), '256000');
  await ctx.user.click(form.getByLabelText('high'));
  await ctx.user.selectOptions(form.getByLabelText('Usual effort'), 'high');
  await ctx.user.type(form.getAllByLabelText('Input')[0] ?? document.body, '1.5');
  await ctx.user.type(form.getAllByLabelText('Output')[0] ?? document.body, '6');
  await ctx.user.click(form.getByRole('button', { name: 'Save model' }));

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
  const ctx = setupTest('/model-providers?provider=orchard', {});

  const add = await ctx.page.findByRole('button', { name: 'Add a model to The orchard' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.type(form.getByLabelText(/^ID/u), 'thistle-2');
  await ctx.user.type(form.getByLabelText('Context window'), '256000');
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
  await ctx.user.click(form.getByRole('button', { name: 'Save model' }));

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
  const ctx = setupTest('/model-providers?provider=orchard', {});

  const add = await ctx.page.findByRole('button', { name: 'Add a model to The orchard' });

  await ctx.user.click(add);

  const form = within(ctx.page.getByRole('form', { name: 'Add a model to The orchard' }));

  await ctx.user.type(form.getByLabelText(/^ID/u), 'pear-1');

  expect([
    form.getByRole('alert').textContent,
    form.getByRole('button', { name: 'Save model' }).hasAttribute('disabled'),
  ]).toStrictEqual(['The orchard already lists pear-1.', true]);
});

test('it offers no form for a model at a provider that this release lacks', async () => {
  const ctx = setupTest('/model-providers?provider=orchard', {
    providers: [buildMockProvider({ connect: 'none', asks: null, models: [] })],
  });

  await ctx.page.findByRole('heading', { level: 1, name: 'The orchard' });

  expect(ctx.page.queryByText('Add a model')).toBeNull();
});

test('it removes only a model that you typed in, once you confirm', async () => {
  const ctx = setupTest('/model-providers?provider=orchard', {
    providers: [
      buildMockProvider({
        models: [buildMockModel(), buildMockModel({ id: 'fig-3', name: 'Fig 3', isYours: true })],
      }),
    ],
  });

  const remove = await ctx.page.findByRole('button', { name: /^Remove/u });

  await ctx.user.click(remove);

  const before = ctx.readPresses();
  const question = within(ctx.page.getByRole('dialog', { name: 'Remove Fig 3?' }));

  ctx.stub.updateValue('models.read', { ...ctx.models, providers: [buildMockProvider()] });

  await ctx.user.click(question.getByRole('button', { name: 'Remove' }));

  await waitFor(() => {
    expect(ctx.page.getByRole('button', { name: 'Add a model to The orchard' })).toHaveFocus();
  });

  expect({ before, after: ctx.readPresses() }).toStrictEqual({
    before: [],
    after: [
      { operation: 'models.set-model', input: { provider: 'orchard', id: 'fig-3', model: null } },
    ],
  });
});

test('it warns before you replace a model that you added', async () => {
  const ctx = setupTest('/model-providers?provider=orchard', {
    providers: [buildMockProvider({ models: [buildMockModel({ isYours: true })] })],
  });

  const add = await ctx.page.findByRole('button', { name: 'Add a model to The orchard' });

  await ctx.user.click(add);
  await ctx.user.keyboard('pear-1');

  expect(ctx.page.getByRole('button', { name: 'Replace model' })).toBeVisible();
  expect(ctx.page.getByRole('status')).toHaveTextContent('You already added pear-1');
});

test.each(['Cancel', 'Save model'])('it takes you back to Add a model after %s', async (button) => {
  const ctx = setupTest('/model-providers?provider=orchard', {});

  const add = await ctx.page.findByRole('button', { name: 'Add a model to The orchard' });

  await ctx.user.click(add);
  await ctx.user.type(ctx.page.getByLabelText(/^ID/u), 'willow-2');
  await ctx.user.type(ctx.page.getByLabelText('Context window'), '12000');
  await ctx.user.click(ctx.page.getByRole('button', { name: button }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('dialog')).toBeNull();
  });

  expect(add).toHaveFocus();
});

test('it returns the focus to Connect after Escape', async () => {
  const ctx = setupTest('/model-providers?provider=orchard', {});

  const connect = await ctx.page.findByRole('button', { name: 'Connect' });

  await ctx.user.click(connect);
  await ctx.user.keyboard('{Escape}');

  expect(connect).toHaveFocus();
});

test('it returns the focus to Connect after the last step', async () => {
  const ctx = setupTest('/model-providers', {});

  await ctx.openSignIn('Grove', 'garden-key');
  await ctx.submitSignIn('Connect');

  const skip = await ctx.page.findByRole('button', { name: 'Skip' });

  await ctx.user.click(skip);

  expect(ctx.page.getByRole('button', { name: 'Connect' })).toHaveFocus();
});

test.each([
  { opener: 'Disconnect', dialog: 'Disconnect Grove?', answer: 'Keep' },
  {
    opener: 'Replace the API key',
    dialog: 'Replace the API key of Grove',
    answer: 'Cancel',
  },
])('it changes nothing and gives $opener the focus back after $answer', async (row) => {
  const ctx = setupTest('/model-providers?account=grove', {
    connections: [buildMockConnection()],
  });

  const opener = await ctx.page.findByRole('button', { name: row.opener });

  await ctx.user.click(opener);

  const dialog = within(ctx.page.getByRole('dialog', { name: row.dialog }));

  await ctx.user.click(dialog.getByRole('button', { name: row.answer }));

  expect(opener).toHaveFocus();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it loads the accounts again when you press the button after a failed read', async () => {
  const ctx = setupTest('/model-providers', {});

  ctx.stub.hold('models.read').reject(new ORPCError('UNAUTHORIZED'));

  const again = await ctx.page.findByRole('button', { name: 'Try again' });

  ctx.stub.release('models.read');

  await ctx.user.click(again);

  const row = await ctx.page.findByRole('listitem', { name: 'The orchard' });

  expect(row).toBeVisible();
});

test('it marks a provider that needs no account, and offers no way to connect one', async () => {
  const ctx = setupTest('/model-providers', {
    providers: [buildMockProvider({ connect: 'none', asks: null })],
  });

  const row = await ctx.page.findByRole('listitem', { name: 'The orchard' });

  expect(row).toHaveTextContent('No account needed');
  expect(ctx.page.queryByRole('button', { name: 'Connect' })).toBeNull();
});

test('it finds a model by its ID, and keeps its size and price beside it', async () => {
  const ctx = setupTest('/model-providers?provider=orchard', {
    providers: [
      buildMockProvider({
        models: [
          buildMockModel(),
          buildMockModel({ id: 'plum-2', name: 'Purple fruit', prices: null }),
        ],
      }),
    ],
  });

  const pear = await ctx.page.findByRole('listitem', { name: 'Pear 1' });

  expect(pear).toHaveTextContent('100,000 tokens of context');
  expect(pear).toHaveTextContent('$2 in · $10 out');

  const search = ctx.page.getByRole('searchbox', { name: 'Find a model at The orchard' });

  await ctx.user.type(search, 'PLUM');

  expect(ctx.page.queryByText('Pear 1')).toBeNull();

  expect(ctx.page.getByRole('listitem', { name: 'Purple fruit' })).toHaveTextContent(
    'Price unknown',
  );

  await ctx.user.type(search, 'x');

  expect(ctx.page.getByText('No matching models.')).toBeVisible();
  expect(ctx.page.getByRole('button', { name: 'Add a model to The orchard' })).toBeVisible();
});
