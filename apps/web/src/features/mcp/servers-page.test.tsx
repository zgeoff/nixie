import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { focusManager } from '@tanstack/react-query';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { ServersPage } from './servers-page.tsx';
import { buildMockServer } from './test-utils/build-mock-server.ts';
import type { ServersRead } from './types.ts';

function setupTest(read: Partial<ServersRead>) {
  const assign = spyOn(globalThis.location, 'assign').mockImplementation(() => {});

  onTestFinished(() => {
    assign.mockRestore();
  });

  const stub = buildStubNixie({
    'mcp.list-servers': {
      servers: [],
      returnURL: 'https://nixie.example/sign-in/return',
      ...read,
    },
    'mcp.connect': { server: 'orchard', state: 'needs-sign-in' },
    'mcp.find-sign-in': { site: 'accounts.example' },
    'mcp.sign-in': { authorizeURL: 'https://accounts.example/authorize?state=1', expiresAtMs: 1 },
    'mcp.disconnect': true,
  });

  const user = userEvent.setup();
  const page = render(<ServersPage />, { nixie: stub.nixie });

  return {
    stub,
    openSetup: async () => {
      const trigger = await page.findByRole('button', { name: 'Connect a server' });

      await user.click(trigger);
    },
    openAction: async (name: 'Change' | 'Disconnect') => {
      const trigger = await page.findByRole('button', { name: 'Actions for orchard' });

      await user.click(trigger);
      await user.click(page.getByRole('menuitem', { name }));
    },
    showLatest: (servers: ServersRead['servers']) => {
      focusManager.setFocused(false);

      onTestFinished(() => {
        focusManager.setFocused(undefined);
      });

      stub.updateValue('mcp.list-servers', {
        servers,
        returnURL: 'https://nixie.example/sign-in/return',
      });

      act(() => {
        focusManager.setFocused(true);
      });
    },
    user,
    page,
    readOpened: () => assign.mock.calls.flat(),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it keeps an empty server list in place while you connect in a dialog', async () => {
  const ctx = setupTest({});

  await ctx.page.findByText('No server is connected.');

  expect(ctx.page.queryByRole('form')).toBeNull();

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect a server' }));

  const dialog = ctx.page.getByRole('dialog', { name: 'Connect a server' });

  expect(within(dialog).getByLabelText('Name')).toHaveFocus();

  await ctx.user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

  expect(ctx.page.getByRole('button', { name: 'Connect a server' })).toHaveFocus();
});

test('it says that the servers did not load, and loads them on a press', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  ctx.stub.loseAnswer('mcp.list-servers');

  const again = await ctx.page.findByRole('button', { name: 'Try again' });

  const alert = ctx.page.getByRole('alert').textContent;

  // the form would offer to connect a server while some may be connected
  const form = ctx.page.queryByRole('form');

  await ctx.user.click(again);
  await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect({ alert, form }).toStrictEqual({
    alert: expect.toStartWith('The servers did not load.'),
    form: null,
  });
});

test('it connects a server by its client, then empties the form', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  const name = await ctx.page.findByLabelText('Name');

  await ctx.user.type(name, 'orchard');
  await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://orchard.example/mcp');
  await ctx.user.type(ctx.page.getByLabelText('Client ID'), 'nixie-orchard');
  await ctx.user.type(ctx.page.getByLabelText(/^Scopes/u), 'trees.read trees.write');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect it' }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'mcp.connect',
      input: {
        server: 'orchard',
        url: 'https://orchard.example/mcp',
        signIn: { clientID: 'nixie-orchard', scopes: ['trees.read', 'trees.write'] },
      },
    },
  ]);
});

test('it asks for the name, the address and the client ID before it connects a server', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  const connect = await ctx.page.findByRole('button', { name: 'Connect it' });

  await ctx.user.click(connect);

  expect([
    ctx.page.getByLabelText('Name').hasAttribute('required'),
    ctx.page.getByLabelText('Address').hasAttribute('required'),
    ctx.page.getByLabelText('Client ID').hasAttribute('required'),
    ctx.readPresses(),
  ]).toStrictEqual([true, true, true, []]);
});

test('it connects a private HTTP server with a pasted key and clears the field', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  const name = await ctx.page.findByLabelText('Name');

  await ctx.user.type(name, 'orchard');
  await ctx.user.type(ctx.page.getByLabelText('Address'), 'http://192.168.4.12:8100/mcp');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Use a key' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'orchard-service-key');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect it' }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'mcp.connect',
      input: {
        server: 'orchard',
        url: 'http://192.168.4.12:8100/mcp',
        key: 'orchard-service-key',
      },
    },
  ]);
});

test('it keeps a key that you typed while the server connected', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  const gate = ctx.stub.hold('mcp.connect');

  const name = await ctx.page.findByLabelText('Name');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Use a key' }));

  const key = ctx.page.getByLabelText('Key');

  await ctx.user.type(name, 'orchard');
  await ctx.user.type(ctx.page.getByLabelText('Address'), 'https://orchard.example/mcp');
  await ctx.user.type(key, 'pear-pear-pear');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect it' }));
  await ctx.page.findByRole('button', { name: 'Connecting…' });
  await ctx.user.clear(key);
  await ctx.user.type(key, 'plum-plum-plum');

  ctx.stub.updateValue('mcp.list-servers', {
    servers: [buildMockServer({ access: 'key', signIn: null })],
    returnURL: 'https://nixie.example/sign-in/return',
  });

  gate.resolve();

  await ctx.page.findByRole('listitem', { name: 'orchard' });
  await ctx.page.findByRole('button', { name: 'Connect it' });

  expect(ctx.page.getByLabelText('Key')).toHaveValue('plum-plum-plum');

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'mcp.connect',
      input: { server: 'orchard', url: 'https://orchard.example/mcp', key: 'pear-pear-pear' },
    },
  ]);
});

test('it shows that a server uses a key and gives it no sign-in button', async () => {
  const ctx = setupTest({ servers: [buildMockServer({ access: 'key', signIn: null })] });

  const server = await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect({
    access: within(server).queryByText('Connected with a key'),
    signIn: within(server).queryByRole('button', { name: /sign in/iu }),
  }).toStrictEqual({ access: expect.anything(), signIn: null });
});

test('it shows the return address beside the client ID', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  const form = await ctx.page.findByRole('form', { name: 'Connect a server' });

  expect([
    within(form).queryByText('https://nixie.example/sign-in/return'),
    within(form).queryByLabelText('Client ID'),
  ]).toStrictEqual([expect.anything(), expect.anything()]);
});

test('it says that a sign-in needs a web address when nixie has none', async () => {
  const ctx = setupTest({ returnURL: null });

  await ctx.openSetup();

  const note = await ctx.page.findByRole('note');

  expect(note.textContent).toBe('A sign-in needs nixie to have a web address of its own.');
});

test('it says why you can not sign in to a server while nixie has no web address', async () => {
  const ctx = setupTest({
    returnURL: null,
    servers: [
      buildMockServer({
        access: 'needs-sign-in',
        signIn: { clientID: 'nixie-orchard', scopes: [], isEnded: false },
        tools: null,
      }),
    ],
  });

  const row = await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect({
    note: within(row).getByRole('note').textContent,
    button: within(row).getByRole('button', { name: 'Sign in' }),
  }).toStrictEqual({
    note: 'A sign-in needs nixie to have a web address of its own.',
    button: expect.toSatisfy((button: HTMLButtonElement) => button.disabled),
  });
});

test('it says why a server was not connected, and keeps what you typed', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  ctx.stub.updateResult('mcp.connect', {
    kind: 'invalid',
    issues: [{ path: ['url'], message: 'write an https address' }],
  });

  const name = await ctx.page.findByLabelText('Name');

  await ctx.user.type(name, 'orchard');
  await ctx.user.type(ctx.page.getByLabelText('Address'), 'http://orchard.example/mcp');
  await ctx.user.type(ctx.page.getByLabelText('Client ID'), 'nixie-orchard');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Connect it' }));

  const alert = await ctx.page.findByRole('alert');

  expect([alert.textContent, name]).toStrictEqual([
    'The server was not connected. nixie refused it: write an https address.',
    expect.toSatisfy((field: HTMLInputElement) => field.value === 'orchard'),
  ]);
});

test('it lists what each tool does, those left out with the reason, and those that are gone', async () => {
  const ctx = setupTest({
    servers: [
      buildMockServer({
        tools: [
          { name: 'count-trees', isReadOnly: true },
          { name: 'prune', isReadOnly: false },
        ],
        leftOut: [{ name: 'water the roses', reason: 'nixie cannot use its name' }],
        gone: ['graft'],
      }),
    ],
  });

  const summary = await ctx.page.findByText('2 tools');

  await ctx.user.click(summary);

  const tools = ctx.page.getByRole('list', { name: 'Tools of orchard' });
  const shown = within(tools).getAllByRole('listitem');

  expect(shown.map((tool) => tool.textContent)).toStrictEqual([
    'count-treesOnly reads',
    'pruneChanges things',
    'water the rosesLeft out, because nixie cannot use its name',
    'graftGone from the server',
  ]);
});

test('it shows the text of a server as text, never as markup', async () => {
  const ctx = setupTest({
    servers: [
      buildMockServer({ tools: [{ name: '<img src="x" alt="probe">', isReadOnly: false }] }),
    ],
  });

  await ctx.page.findByText('1 tool');

  const tools = ctx.page.getByRole('list', { name: 'Tools of orchard' });

  expect([tools.querySelector('img'), tools.textContent]).toStrictEqual([
    null,
    '<img src="x" alt="probe">Changes things',
  ]);
});

test('it says what keeps a server from working and when nixie tries it again', async () => {
  const ctx = setupTest({
    servers: [
      buildMockServer({
        isUnhealthy: true,
        trouble: { reason: 'the server refused the sign-in', nextTryAtMs: 1_800_000_060_000 },
      }),
    ],
  });

  await ctx.page.findByRole('listitem', { name: 'orchard' });

  const status = ctx.page.getByRole('status');

  expect([status.textContent, status.querySelector('time')?.dateTime]).toStrictEqual([
    expect.stringContaining(
      'nixie keeps failing to list its tools: the server refused the sign-in. It tries again',
    ),
    '2027-01-15T08:01:00.000Z',
  ]);
});

test('it drops what you typed in the change of a server when you cancel it', async () => {
  const ctx = setupTest({ servers: [buildMockServer({ url: 'https://orchard.example/mcp' })] });

  await ctx.openAction('Change');
  await ctx.user.type(ctx.page.getByLabelText('Address'), '/other');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.openAction('Change');

  expect(ctx.page.getByLabelText('Address')).toHaveValue('https://orchard.example/mcp');
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it keeps a server when you press Keep', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Disconnect');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Keep' }));

  expect([
    ctx.page.queryByRole('button', { name: 'Disconnect it' }),
    ctx.page.queryByRole('button', { name: 'Actions for orchard' }),
    ctx.readPresses(),
  ]).toStrictEqual([null, expect.anything(), []]);
});

test('it finds the site of a server and opens it when you sign in', async () => {
  const ctx = setupTest({
    servers: [
      buildMockServer({
        access: 'needs-sign-in',
        signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'], isEnded: false },
        tools: null,
      }),
    ],
  });

  const signIn = await ctx.page.findByRole('button', { name: 'Sign in' });

  await ctx.user.click(signIn);

  await waitFor(() => {
    expect(ctx.readOpened()).toStrictEqual(['https://accounts.example/authorize?state=1']);
  });

  // nixie refuses an ID for a press whose answer it keeps no copy of
  expect(ctx.stub.calls.filter((call) => call.operation !== 'mcp.list-servers')).toStrictEqual([
    {
      operation: 'mcp.find-sign-in',
      input: { server: 'orchard' },
      clientActionID: expect.any(String),
    },
    { operation: 'mcp.sign-in', input: { server: 'orchard' } },
  ]);
});

test('it says why a sign-in did not start, and opens no site', async () => {
  const ctx = setupTest({
    servers: [
      buildMockServer({
        access: 'needs-sign-in',
        signIn: { clientID: 'nixie-orchard', scopes: [], isEnded: true },
      }),
    ],
  });

  ctx.stub.updateResult('mcp.find-sign-in', {
    kind: 'sent',
    actionID: 'action-1',
    outcome: { kind: 'failed', reason: 'the server does not say where to sign in' },
  });

  const signIn = await ctx.page.findByRole('button', { name: 'Sign in again' });

  await ctx.user.click(signIn);

  const alert = await ctx.page.findByRole('alert');

  expect([alert.textContent, ctx.readOpened()]).toStrictEqual([
    'The sign-in did not start. Sending it failed: the server does not say where to sign in.',
    [],
  ]);
});

test.each([
  { name: 'a key', change: { access: 'key', signIn: null } as const },
  { name: 'another address', change: { url: 'https://orchard.example/tools' } },
])('it drops the problem of an old sign-in once the server has $name', async (row) => {
  const server = buildMockServer({
    access: 'needs-sign-in',
    signIn: { clientID: 'nixie-orchard', scopes: [], isEnded: false },
  });

  const ctx = setupTest({ servers: [server] });

  ctx.stub.updateResult('mcp.find-sign-in', {
    kind: 'sent',
    actionID: 'action-1',
    outcome: { kind: 'failed', reason: 'the server does not say where to sign in' },
  });

  const signIn = await ctx.page.findByRole('button', { name: 'Sign in' });

  await ctx.user.click(signIn);
  await ctx.page.findByText(/The sign-in did not start/u);

  ctx.showLatest([{ ...server, ...row.change }]);

  await waitFor(() => {
    expect(ctx.page.queryByText(/The sign-in did not start/u)).toBeNull();
  });
});

test('it changes a server from what it holds, its client and scopes among it', async () => {
  const ctx = setupTest({
    servers: [buildMockServer({ about: 'Counts trees.', within: '10.0.0.0/8' })],
  });

  await ctx.openAction('Change');

  const address = ctx.page.getByLabelText('Address');

  await ctx.user.clear(address);
  await ctx.user.type(address, 'https://orchard.example/tools');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the change' }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'mcp.connect',
      input: {
        server: 'orchard',
        url: 'https://orchard.example/tools',
        about: 'Counts trees.',
        within: '10.0.0.0/8',
        signIn: { clientID: 'nixie-orchard', scopes: ['trees.read'] },
        replaces: true,
      },
    },
  ]);
});

test('it disconnects a server once you confirm it', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Disconnect');

  ctx.stub.updateValue('mcp.list-servers', { servers: [], returnURL: null });

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Disconnect it' }));
  await ctx.page.findByText('No server is connected.');

  expect(ctx.readPresses()).toStrictEqual([
    { operation: 'mcp.disconnect', input: { server: 'orchard' } },
  ]);
});

test('it sends only the key when you switch a signed-in server to a key', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Change');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Use a key' }));
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'sprout-sprout');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the change' }));

  await waitFor(() => {
    expect(ctx.page.queryByRole('dialog')).toBeNull();
  });

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'mcp.connect',
      input: {
        server: 'orchard',
        url: 'https://orchard.example/mcp',
        key: 'sprout-sprout',
        replaces: true,
      },
    },
  ]);
});

test('it drops the pasted key when you switch to OAuth', async () => {
  const ctx = setupTest({ servers: [buildMockServer({ access: 'key', signIn: null })] });

  await ctx.openAction('Change');
  await ctx.user.type(ctx.page.getByLabelText('Key'), 'sprout-sprout');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Sign in with OAuth' }));
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Use a key' }));

  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
  expect(ctx.page.queryByLabelText('Client ID')).toBeNull();
});

test('it shows the requested scopes before you edit a server', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  const row = await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect(within(row).getByText('Requested scopes').parentElement).toHaveTextContent('trees.read');
});

test('it keeps the draft when the first server appears in another tab', async () => {
  const ctx = setupTest({});

  await ctx.openSetup();

  const name = await ctx.page.findByLabelText('Name');

  await ctx.user.type(name, 'nursery');

  ctx.showLatest([buildMockServer()]);

  await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect(ctx.page.getByLabelText('Name')).toHaveValue('nursery');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));

  expect(ctx.page.queryByRole('form')).toBeNull();
});

test('it refuses to replace a connection changed in another tab', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Change');
  await ctx.user.type(ctx.page.getByLabelText('What it is for, if you like'), 'Counting fruit');

  ctx.showLatest([buildMockServer({ access: 'key', signIn: null })]);

  await ctx.page.findByText('Connected with a key');
  await ctx.user.click(ctx.page.getByRole('button', { name: 'Save the change' }));

  expect(ctx.readPresses()).toStrictEqual([]);
  expect(ctx.page.getByRole('alert')).toHaveTextContent('changed');

  await ctx.user.click(ctx.page.getByRole('button', { name: 'Cancel' }));
  await ctx.openAction('Change');

  expect(ctx.page.getByLabelText('Key')).toHaveValue('');
});

test('it refuses to disconnect a different address under the same server name', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Disconnect');

  ctx.showLatest([buildMockServer({ url: 'https://nursery.example/mcp' })]);

  await ctx.page.findByText('https://nursery.example/mcp');

  const ask = within(ctx.page.getByRole('dialog', { name: 'Disconnect orchard?' }));
  const confirm = ask.getByRole('button', { name: 'Disconnect it' });

  await ctx.user.click(confirm);

  expect(ctx.readPresses()).toStrictEqual([]);
  expect(confirm).toBeDisabled();
  expect(ask.getByRole('alert')).toHaveTextContent('connection changed');

  await ctx.user.click(ask.getByRole('button', { name: 'Keep' }));
  await ctx.openAction('Disconnect');

  const reopened = within(ctx.page.getByRole('dialog', { name: 'Disconnect orchard?' }));

  expect(reopened.getByText('https://nursery.example/mcp')).toBeVisible();
  expect(reopened.getByRole('button', { name: 'Disconnect it' })).toBeEnabled();
});

test('it leaves Disconnect available when only the tool list changes', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Disconnect');

  ctx.showLatest([buildMockServer({ tools: [] })]);

  await ctx.page.findByText('This server offers no tools.');

  expect(ctx.page.getByRole('button', { name: 'Disconnect it' })).toBeEnabled();
  expect(ctx.page.queryByRole('alert')).toBeNull();
});

test('it keeps an edit available when only the tool list changes', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Change');
  await ctx.user.type(ctx.page.getByLabelText('What it is for, if you like'), 'Counting fruit');

  ctx.showLatest([buildMockServer({ tools: [] })]);

  await ctx.page.findByText('This server offers no tools.');

  expect(ctx.page.getByRole('button', { name: 'Save the change' })).toBeEnabled();
  expect(ctx.page.getByLabelText('What it is for, if you like')).toHaveValue('Counting fruit');
});

test('it returns focus to the server menu when you cancel with Escape', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Change');
  await ctx.user.keyboard('{Escape}');

  expect(ctx.page.getByRole('button', { name: 'Actions for orchard' })).toHaveFocus();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it focuses Keep and lets you cancel disconnection with Escape', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  await ctx.openAction('Disconnect');

  const dialog = ctx.page.getByRole('dialog', { name: 'Disconnect orchard?' });

  expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus();

  await ctx.user.keyboard('{Escape}');

  expect(ctx.page.getByRole('button', { name: 'Actions for orchard' })).toHaveFocus();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it keeps setup closed while the list loads', async () => {
  const ctx = setupTest({});
  const gate = ctx.stub.hold('mcp.list-servers');

  const status = await ctx.page.findByRole('status');

  expect(status).toHaveTextContent('Loading the servers…');
  expect(ctx.page.queryByRole('form')).toBeNull();

  gate.resolve();

  await ctx.page.findByRole('button', { name: 'Connect a server' });
});

test('it explains why you cannot sign in again without a return address', async () => {
  const ctx = setupTest({ returnURL: null, servers: [buildMockServer()] });

  const row = await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect(within(row).getByRole('button', { name: 'Sign in again' })).toBeDisabled();
  expect(within(row).getByRole('note')).toHaveTextContent('web address');
});

test('it restores focus to Connect a server after cancelling setup', async () => {
  const ctx = setupTest({ servers: [buildMockServer()] });

  const add = await ctx.page.findByRole('button', { name: 'Connect a server' });

  await ctx.user.click(add);
  await ctx.user.keyboard('{Escape}');

  expect(ctx.page.getByRole('button', { name: 'Connect a server' })).toHaveFocus();
  expect(ctx.readPresses()).toStrictEqual([]);
});

test('it counts unavailable tools separately from the tools that can make changes', async () => {
  const ctx = setupTest({
    servers: [
      buildMockServer({
        tools: [{ name: 'prune', isReadOnly: false }],
        leftOut: [{ name: 'hose off', reason: 'nixie cannot use its name' }],
        gone: ['spray'],
      }),
    ],
  });

  const row = await ctx.page.findByRole('listitem', { name: 'orchard' });

  expect(within(row).getByText('1 can make changes, 2 unavailable')).toBeInTheDocument();
});

test('it distinguishes a server with no tools from one still waiting for a list', async () => {
  const ctx = setupTest({
    servers: [buildMockServer({ tools: [] }), buildMockServer({ name: 'potting', tools: null })],
  });

  const orchard = await ctx.page.findByRole('listitem', { name: 'orchard' });

  const potting = ctx.page.getByRole('listitem', { name: 'potting' });

  expect(orchard).toHaveTextContent('This server offers no tools.');
  expect(potting).toHaveTextContent('nixie has not listed its tools yet.');
});
