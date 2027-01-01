import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { mailModule } from './mail-module.ts';
import { buildMockListedMail } from './test-utils/build-mock-listed-mail.ts';

function setupTest() {
  const mailbox = {
    mailboxID: 'mailbox-1',
    address: 'nixie@mail.example',
    connectedAtMs: 1_800_000_000_000,
    tokenFingerprint: '4f2a',
  };

  const stub = buildStubNixie({
    'mail.read-mailbox': mailbox,
    'mail.list': { mails: [], next: null },
    'mail.connect': { mailboxID: 'mailbox-1' },
    'mail.disconnect': null,
    'mail.forget': null,
  });

  return {
    ...stub,
    mailbox,
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => [call.operation, call.input]),
    renderPage: (path = '/mailbox') => {
      const root = createRootRoute();

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: [path] }),
        routeTree: root.addChildren([...(mailModule.routes?.(root) ?? [])]),
      });

      return render(<RouterProvider router={router} />, {
        nixie: stub.nixie,
        modules: [mailModule],
      });
    },
  };
}

test('it separates the mailbox credentials from the mail and links to the settings', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [
      buildMockListedMail({ mailID: 'mail-3', from: 'shop@seeds.example', subject: 'Seeds' }),
      buildMockListedMail({ mailID: 'mail-2', subject: '' }),
      buildMockListedMail({ mailID: 'mail-1', from: null, subject: null }),
    ],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByText("The assistant's mailbox is nixie@mail.example.");
  await rendered.findByRole('listitem', { name: 'Mail: Seeds' });

  const page = rendered.getByRole('main').textContent;

  expect({
    hasToken: page.includes('token 4f2a'),
    hasSender: page.includes('shop@seeds.example'),
    rows: rendered.getAllByRole('listitem').map((row) => row.getAttribute('aria-label')),
  }).toStrictEqual({
    hasToken: false,
    hasSender: true,
    rows: [
      'Mail: Seeds',
      'Mail: No subject',
      "Mail: The record of this mail is damaged, so nixie can't show it.",
    ],
  });

  expect(rendered.queryByRole('button', { name: 'Disconnect' })).toBeNull();

  await ctx.user.click(rendered.getByRole('link', { name: 'Mailbox settings' }));
  await rendered.findByRole('button', { name: 'Disconnect' });

  expect(rendered.getByRole('main')).toHaveTextContent('token 4f2a');
  expect(rendered.queryByRole('listitem')).toBeNull();
});

test('it shows the mail that went out on a press, and says what became of each', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  await rendered.findByText('No mail yet.');

  const sent = { from: 'nixie@mail.example', to: ['sam@example.org', 'kim@example.org'] };

  ctx.updateValue('mail.list', {
    mails: [
      buildMockListedMail({ ...sent, mailID: 'mail-4', subject: 'Waiting', state: 'queued' }),
      buildMockListedMail({ ...sent, mailID: 'mail-3', subject: 'Unsure', state: 'unsure' }),
      buildMockListedMail({ ...sent, mailID: 'mail-2', subject: 'Failed', state: 'failed' }),
      buildMockListedMail({ ...sent, mailID: 'mail-1', subject: 'Gone', state: 'sent' }),
    ],
    next: null,
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Sent' }));
  await rendered.findByRole('listitem', { name: 'Mail: Gone' });

  const rows: unknown[] = rendered.getAllByRole('listitem').map((row) => row.textContent);

  expect({ rows, input: ctx.calls.at(-1)?.input }).toStrictEqual({
    rows: [
      expect.stringMatching(
        /^To sam@example\.org, kim@example\.org.*nixie has not heard yet that it went\./u,
      ),
      expect.toInclude('Nobody can tell whether it went.'),
      expect.toInclude('It did not go.'),
      expect.not.stringMatching(/not go|whether/u),
    ],
    input: { box: 'sent', limit: 50 },
  });
});

test('it says that the mailbox did not load, and loads it on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('mail.read-mailbox', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.renderPage('/mailbox-settings');

  const again = await rendered.findByRole('button', { name: 'Load the mailbox again' });

  // the form would offer to connect a mailbox while one may be connected
  const forms = rendered.queryAllByRole('form').length;

  ctx.updateValue('mail.read-mailbox', ctx.mailbox);

  await ctx.user.click(again);
  await rendered.findByText("The assistant's mailbox is nixie@mail.example.");

  expect(forms).toBe(0);
});

test('it says that the mail did not load, and loads it on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('mail.list', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the disk is full',
  });

  const rendered = ctx.renderPage();

  const again = await rendered.findByRole('button', { name: 'Load it again' });

  ctx.updateValue('mail.list', { mails: [], next: null });

  await ctx.user.click(again);

  await expect(rendered.findByText('No mail yet.')).resolves.toBeInTheDocument();
});

test('it connects a mailbox with the words you pasted trimmed, then shows the mailbox', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.read-mailbox', null);

  const rendered = ctx.renderPage('/mailbox-settings');

  const found = await rendered.findByRole('form', { name: 'Connect a mailbox' });

  const form = within(found);
  const connect = form.getByRole('button', { name: 'Connect' });
  const token = form.getByLabelText('API token');

  await ctx.user.type(form.getByLabelText('Address'), 'nixie@mail.example');

  const isEarly = connect.hasAttribute('disabled');

  await ctx.user.type(token, ' pear-tree-gate ');

  ctx.updateValue('mail.read-mailbox', ctx.mailbox);

  const kind = token.getAttribute('type');

  await ctx.user.click(connect);
  await rendered.findByText("The assistant's mailbox is nixie@mail.example.");

  expect({ isEarly, kind, changes: ctx.readChanges() }).toStrictEqual({
    isEarly: true,
    kind: 'password',
    changes: [['mail.connect', { address: 'nixie@mail.example', token: 'pear-tree-gate' }]],
  });
});

test('it says why nixie did not connect a mailbox, and keeps what you wrote', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.read-mailbox', null);

  ctx.updateResult('mail.connect', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'other-mailbox', address: 'shed@mail.example' },
    sentence: 'shed@mail.example is connected. Disconnect it first, then connect another mailbox.',
  });

  const rendered = ctx.renderPage('/mailbox-settings');

  const found = await rendered.findByRole('form', { name: 'Connect a mailbox' });

  const form = within(found);
  const address = form.getByLabelText('Address');

  await ctx.user.type(address, 'nixie@mail.example');
  await ctx.user.type(form.getByLabelText('API token'), 'pear-tree-gate');
  await ctx.user.click(form.getByRole('button', { name: 'Connect' }));

  await expect(form.findByRole('alert')).resolves.toHaveTextContent(
    'The mailbox did not connect. shed@mail.example is connected. Disconnect it first, then connect another mailbox.',
  );

  expect(address).toHaveValue('nixie@mail.example');
});

test('it disconnects the mailbox on a second press, and keeps the mail', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage('/mailbox-settings');

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  const before = ctx.readChanges();

  ctx.updateValue('mail.read-mailbox', null);

  await ctx.user.click(rendered.getByRole('button', { name: 'Disconnect it' }));
  await rendered.findByRole('form', { name: 'Connect a mailbox' });
  await ctx.user.click(rendered.getByRole('link', { name: 'Mailbox' }));
  await rendered.findByRole('listitem');
  await rendered.findByText('No mailbox connected. Open Mailbox settings to connect one.');

  expect(rendered.queryByRole('form')).toBeNull();

  expect({
    before,
    changes: ctx.readChanges(),
    rows: rendered.getAllByRole('listitem').length,
  }).toStrictEqual({ before: [], changes: [['mail.disconnect', {}]], rows: 1 });
});

test('it keeps the mailbox when you press Keep', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage('/mailbox-settings');

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);
  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));

  expect({
    changes: ctx.readChanges(),
    groups: rendered.queryAllByRole('group', { name: 'Disconnect the mailbox' }).length,
  }).toStrictEqual({ changes: [], groups: 0 });
});

test("it forgets a mail with the feature's own forget, on a second press", async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const sure = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(sure).toBeEnabled();
  });

  ctx.updateValue('mail.list', { mails: [], next: null });

  await ctx.user.click(sure);
  await rendered.findByText('No mail yet.');

  expect(ctx.readChanges()).toStrictEqual([['mail.forget', { mailID: 'mail-1' }]]);
});

test('it says what forgetting a mail takes with it and what stays', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  expect(rendered.getByRole('group', { name: 'Forget this mail' })).toHaveTextContent(
    'Forget this mail for good? nixie erases its people, its words and its private attachments. Saved files stay. Your mail service keeps its own copy. Other records and past conversations stay.',
  );
});

test('it warns of older backups once a mail is forgotten, and not before', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const forget = await rendered.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const sure = rendered.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(sure).toBeEnabled();
  });

  const early = rendered.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  ctx.updateValue('mail.list', { mails: [], next: null });

  await ctx.user.click(sure);
  await rendered.findByText('No mail yet.');

  expect([
    early,
    rendered.queryByText(
      'Restoring an older backup can bring it back. Delete older backups to prevent that.',
    ),
  ]).toStrictEqual([null, expect.anything()]);
});

test('it shows the older mail on a press', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ mailID: 'mail-2', subject: 'Newer' })],
    next: 'mail-2',
  });

  const rendered = ctx.renderPage();

  const older = await rendered.findByRole('button', { name: 'Show older mail' });

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ mailID: 'mail-1', subject: 'Older' })],
    next: null,
  });

  await ctx.user.click(older);
  await rendered.findByRole('listitem', { name: 'Mail: Older' });

  expect({
    rows: rendered.getAllByRole('listitem').map((row) => row.getAttribute('aria-label')),
    last: ctx.calls.at(-1)?.input,
  }).toStrictEqual({
    rows: ['Mail: Newer', 'Mail: Older'],
    last: { box: 'received', limit: 50, before: 'mail-2' },
  });
});

test('it keeps the address you typed when it can no longer read the mailbox', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.read-mailbox', null);

  const rendered = ctx.renderPage('/mailbox-settings');

  const address = await rendered.findByLabelText('Address');

  await ctx.user.type(address, 'pear@mail.example');

  ctx.updateResult('mail.read-mailbox', { kind: 'unreachable', operation: 'mail.read-mailbox' });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('The mailbox did not load.', { exact: false });

  expect(rendered.queryByDisplayValue('pear@mail.example')).toBeInTheDocument();
});
