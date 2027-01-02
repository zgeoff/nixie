import { expect, test } from 'bun:test';
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRouter,
} from '@tanstack/react-router';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { renderLivePages } from '../../system/test-utils/render-live-pages.tsx';
import { render } from '../../system/test-utils/render.tsx';
import { MAIL_SUBJECT_TYPE } from './constants.ts';
import { mailModule } from './mail-module.ts';
import { buildMockListedMail } from './test-utils/build-mock-listed-mail.ts';

function setupTest() {
  const timer = buildStubTimer();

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
    timer,
    mailbox,
    user: userEvent.setup(),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => [call.operation, call.input]),
    renderPage: (path = '/mailbox', isLate = false) => {
      const root = createRootRoute();

      const router = createRouter({
        history: createMemoryHistory({ initialEntries: [path] }),
        routeTree: root.addChildren([...(mailModule.routes?.(root) ?? [])]),
      });

      return render(
        <CatchUpContext
          value={{
            late: isLate ? ['mail.read-mailbox'] : [],
            addWait: () => () => {},
            isWaiting: isLate,
          }}
        >
          <RouterProvider router={router} />
        </CatchUpContext>,
        {
          nixie: { ...stub.nixie, startTimer: timer.startTimer },
          modules: [mailModule],
        },
      );
    },
  };
}

test('it identifies the selected mail and returns focus to its actions when you keep it', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ subject: 'Garden plan' })],
    next: null,
  });

  const page = ctx.renderPage();

  const menu = await page.findByRole('button', { name: 'Actions for Garden plan' });

  expect(page.queryByRole('button', { name: 'Forget' })).toBeNull();

  await ctx.user.click(menu);
  await ctx.user.click(page.getByRole('menuitem', { name: 'Forget' }));

  const dialog = page.getByRole('dialog');

  expect(dialog).toHaveTextContent('Garden plan');

  await ctx.user.keyboard('{Escape}');

  expect(menu).toHaveFocus();
  expect(ctx.readChanges()).toHaveLength(0);
});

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

  await rendered.findByText('nixie@mail.example');
  await rendered.findByRole('listitem', { name: 'Mail: Seeds' });

  const page = rendered.getByRole('main').textContent;

  expect({
    hasToken: page.includes('4f2a'),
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

  expect(rendered.getByRole('main')).toHaveTextContent('Token fingerprint4f2a');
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
      expect.stringMatching(/WaitingQueued.*To sam@example\.org, kim@example\.org/u),
      expect.toInclude('Delivery unknown'),
      expect.toInclude('Not sent'),
      expect.toInclude('GoneSent'),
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

  const again = await rendered.findByRole('button', { name: 'Try again' });

  // the form would offer to connect a mailbox while one may be connected
  const forms = rendered.queryAllByRole('form').length;

  ctx.updateValue('mail.read-mailbox', ctx.mailbox);

  await ctx.user.click(again);
  await rendered.findByText('nixie@mail.example');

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

  const again = await rendered.findByRole('button', { name: 'Try again' });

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
  await rendered.findByText('nixie@mail.example');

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
    dialogs: rendered.queryAllByRole('dialog').length,
  }).toStrictEqual({ changes: [], dialogs: 0 });
});

test("it forgets a mail with the feature's own forget, on a second press", async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const forget = await rendered.findByRole('button', { name: /^Actions for /u });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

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

  const forget = await rendered.findByRole('button', { name: /^Actions for /u });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  expect(rendered.getByRole('dialog', { name: 'Forget this mail?' })).toHaveTextContent(
    'This erases “Saturday”, its addresses and its private attachments. Saved files and the copy at your mail service stay. Other records and past conversations stay.',
  );
});

test('it warns of older backups once a mail is forgotten, and not before', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const forget = await rendered.findByRole('button', { name: /^Actions for /u });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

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

test('it keeps the last mail, with no way to forget it, when a new search fails', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'Mail: Saturday' });

  ctx.updateResult('mail.list', { kind: 'unreachable', operation: 'mail.list' });

  await ctx.user.type(
    rendered.getByRole('searchbox', { name: 'Search subject and message' }),
    'pebble{Enter}',
  );

  const alert = await rendered.findByRole('alert');

  await ctx.user.click(within(row).getByRole('button', { name: /^Actions for /u }));

  expect(alert).toHaveTextContent('The mail did not load. These are still the earlier results.');
  expect(row).toBeVisible();
  expect(rendered.getByRole('menuitem', { name: 'Forget' })).toBeDisabled();
});

test.each([
  { state: 'waits for its answer', alerts: 0, settle: () => {} },
  {
    state: 'has failed',
    alerts: 1,
    settle: (gate: PromiseWithResolvers<void>) => {
      gate.resolve();
    },
  },
])(
  'it takes a mail forgotten in another tab off the screen once a new search $state',
  async (row) => {
    const ctx = setupTest();

    ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

    const rendered = renderLivePages({
      stub: ctx,
      module: mailModule,
      path: '/mailbox',
      erasedSubject: { type: MAIL_SUBJECT_TYPE, id: 'mail-1' },
    });

    const mail = await rendered.findByRole('listitem', { name: 'Mail: Saturday' });

    const gate = ctx.hold('mail.list');

    ctx.updateResult('mail.list', { kind: 'unreachable', operation: 'mail.list' });

    await ctx.user.type(
      rendered.getByRole('searchbox', { name: 'Search subject and message' }),
      'pebble{Enter}',
    );

    await waitFor(() => {
      expect(ctx.calls.at(-1)?.input).toHaveProperty('text', 'pebble');
    });

    row.settle(gate);

    await waitFor(() => {
      expect(rendered.queryAllByRole('alert')).toHaveLength(row.alerts);
    });

    expect(mail).toBeVisible();

    await rendered.pushErase();

    expect(mail).not.toBeInTheDocument();
  },
);

test('it says that the mail is from an earlier filter when the unread mail does not load', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'Mail: Saturday' });

  ctx.updateResult('mail.list', { kind: 'unreachable', operation: 'mail.list' });

  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Unread only' }));

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('The mail did not load. These are still the earlier results.');
  expect(row).toBeVisible();
});

test('it never shows received mail under Sent, whether the sent mail loads or fails', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', { mails: [buildMockListedMail()], next: null });

  const rendered = ctx.renderPage();

  const row = await rendered.findByRole('listitem', { name: 'Mail: Saturday' });

  const gate = ctx.hold('mail.list');

  ctx.updateResult('mail.list', { kind: 'unreachable', operation: 'mail.list' });

  await ctx.user.click(rendered.getByRole('button', { name: 'Sent' }));

  const whileLoading = [row.isConnected, rendered.queryByText('Loading the mail…') !== null];

  gate.resolve();

  const alert = await rendered.findByRole('alert');

  expect(whileLoading).toStrictEqual([false, true]);
  expect(row).not.toBeInTheDocument();
  expect(alert).not.toHaveTextContent('These are still the earlier results.');
});

test('it searches unread mail as you type and keeps the words when you switch to sent mail', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage();

  await rendered.findByText('No mail yet.');
  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Unread only' }));

  const search = rendered.getByRole('searchbox', { name: 'Search subject and message' });

  await ctx.user.type(search, '  pebble ');

  act(() => {
    ctx.timer.advance(300);
  });

  await waitFor(() => {
    expect(ctx.calls.at(-1)?.input).toStrictEqual({
      box: 'received',
      limit: 50,
      isUnread: true,
      text: 'pebble',
    });
  });

  await ctx.user.click(rendered.getByRole('button', { name: 'Sent' }));
  await rendered.findByText('No matches in sent mail.');

  expect(ctx.calls.at(-1)?.input).toStrictEqual({ box: 'sent', limit: 50, text: 'pebble' });
  expect(rendered.queryByRole('checkbox')).toBeNull();
});

test('it retries the failed older page without replacing newer mail', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ mailID: 'mail-2', subject: 'Shoal' })],
    next: 'mail-2',
  });

  const rendered = ctx.renderPage();

  const older = await rendered.findByRole('button', { name: 'Show older mail' });

  ctx.updateResult('mail.list', { kind: 'unreachable', operation: 'mail.list' });

  await ctx.user.click(older);

  const alert = await rendered.findByRole('alert');

  expect(alert).toHaveTextContent('Older mail did not load.');

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ subject: 'Harbour' })],
    next: null,
  });

  await ctx.user.click(older);
  await rendered.findByText('Harbour');

  expect(rendered.queryByText('Shoal')).toBeInTheDocument();
  expect(ctx.calls.at(-1)?.input).toStrictEqual({ box: 'received', limit: 50, before: 'mail-2' });
});

test('it closes the disconnect question if another mailbox takes its place', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage('/mailbox-settings');

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  ctx.updateValue('mail.read-mailbox', {
    ...ctx.mailbox,
    mailboxID: 'mailbox-2',
    address: 'reef@mail.example',
  });

  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByText('reef@mail.example');

  expect(rendered.queryByRole('dialog')).toBeNull();
});

test('it keeps a forget question attached to its mail while you search and clear with Escape', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ subject: 'Sea glass' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  await rendered.findByText('Unread');

  const search = rendered.getByRole('searchbox', { name: 'Search subject and message' });

  await ctx.user.type(search, 'sea{Enter}');

  const forget = await rendered.findByRole('button', { name: /^Actions for /u });

  await waitFor(() => {
    expect(forget).toBeEnabled();
  });

  await ctx.user.click(forget);
  await ctx.user.click(rendered.getByRole('menuitem', { name: 'Forget' }));

  expect(search).toBeDisabled();

  await ctx.user.click(rendered.getByRole('button', { name: 'Keep' }));
  await ctx.user.click(search);
  await ctx.user.keyboard('{Escape}');
  await rendered.findByText('Sea glass');

  expect(search).toHaveValue('');
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it closes a disconnect question when it can no longer check the connected account', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage('/mailbox-settings');

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  ctx.updateResult('mail.read-mailbox', { kind: 'unreachable', operation: 'mail.read-mailbox' });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  await rendered.findByRole('button', { name: 'Try again' });

  expect(rendered.queryByRole('button', { name: 'Disconnect it' })).toBeNull();
  expect(rendered.queryByRole('form')).toBeNull();
});

test('it protects a filled form during a failed refresh and its retry', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.read-mailbox', null);

  const rendered = ctx.renderPage('/mailbox-settings');

  const address = await rendered.findByLabelText('Address');

  await ctx.user.type(address, 'dock@mail.example');
  await ctx.user.type(rendered.getByLabelText('API token'), 'paper-harbour');

  ctx.updateResult('mail.read-mailbox', { kind: 'unreachable', operation: 'mail.read-mailbox' });
  globalThis.dispatchEvent(new Event('visibilitychange'));

  const retry = await rendered.findByRole('button', { name: 'Try again' });

  const connect = rendered.getByRole('button', { name: 'Connect' });

  expect(connect).toBeDisabled();

  fireEvent.submit(rendered.getByRole('form'));

  const reading = Promise.withResolvers<null>();

  ctx.updateValueByInput('mail.read-mailbox', () => reading.promise);

  await ctx.user.click(retry);
  await ctx.user.click(address);
  await ctx.user.keyboard('{Enter}');

  expect(connect).toBeDisabled();

  reading.resolve(null);

  await waitFor(() => {
    expect(connect).toBeEnabled();
  });

  expect(address).toHaveValue('dock@mail.example');
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it keeps mailbox changes off during live catch-up', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage('/mailbox-settings', true);

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  expect(disconnect).toBeDisabled();

  ctx.updateValue('mail.read-mailbox', null);
  globalThis.dispatchEvent(new Event('visibilitychange'));

  const address = await rendered.findByLabelText('Address');

  await ctx.user.type(address, 'reef@mail.example');
  await ctx.user.type(rendered.getByLabelText('API token'), 'paper-harbour');

  expect(rendered.getByRole('button', { name: 'Connect' })).toBeDisabled();
});

test.each([{ tokenFingerprint: '72c4' }, { connectedAtMs: 1_800_000_010_000 }])(
  'it waits for the refresh and asks again after reconnecting with %j',
  async (change) => {
    const ctx = setupTest();
    const rendered = ctx.renderPage('/mailbox-settings');

    const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

    await ctx.user.click(disconnect);

    const confirm = rendered.getByRole('button', { name: 'Disconnect it' });
    const reading = Promise.withResolvers<typeof ctx.mailbox>();

    ctx.updateValueByInput('mail.read-mailbox', () => reading.promise);
    globalThis.dispatchEvent(new Event('visibilitychange'));

    await waitFor(() => {
      expect(confirm).toBeDisabled();
    });

    reading.resolve({ ...ctx.mailbox, ...change });

    await rendered.findByRole('button', { name: 'Disconnect' });

    expect(ctx.readChanges()).toStrictEqual([]);
  },
);

test('it tells you when queued mail expires before you disconnect', async () => {
  const ctx = setupTest();
  const rendered = ctx.renderPage('/mailbox-settings');

  const disconnect = await rendered.findByRole('button', { name: 'Disconnect' });

  await ctx.user.click(disconnect);

  expect(rendered.getByRole('dialog', { name: 'Disconnect the mailbox?' })).toHaveTextContent(
    '24 hours or if you connect a different address',
  );
});

test('it keeps the last mail on screen, with Forget off, until a search arrives', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ subject: 'Herb seeds' })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const subject = await rendered.findByText('Herb seeds');

  const search = rendered.getByRole('searchbox', { name: 'Search subject and message' });
  const gate = ctx.hold('mail.list');

  ctx.updateValue('mail.list', { mails: [], next: null });

  await ctx.user.type(search, 'herbs');

  expect(subject).toBeVisible();
  expect(ctx.calls.at(-1)?.input).not.toHaveProperty('text');

  act(() => {
    ctx.timer.advance(300);
  });

  await waitFor(() => {
    expect(ctx.calls.at(-1)?.input).toHaveProperty('text', 'herbs');
  });

  expect(subject).toBeVisible();
  expect(search).toHaveFocus();

  await ctx.user.click(rendered.getByRole('button', { name: 'Actions for Herb seeds' }));

  expect(rendered.getByRole('menuitem', { name: 'Forget' })).toBeDisabled();

  await ctx.user.keyboard('{Escape}');

  gate.resolve();

  await rendered.findByText('No matches in received mail.');

  expect(subject).not.toBeInTheDocument();
});

test('it hides the erased mail immediately and keeps it hidden if the refresh fails', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [
      buildMockListedMail({ subject: 'Morning ferry', from: 'pier@example.org' }),
      buildMockListedMail({ mailID: 'mail-2', subject: 'Evening ferry' }),
    ],
    next: null,
  });

  const page = ctx.renderPage();

  const actions = await page.findByRole('button', { name: 'Actions for Morning ferry' });

  await ctx.user.click(actions);
  await ctx.user.click(page.getByRole('menuitem', { name: 'Forget' }));

  const refresh = ctx.hold('mail.list');

  ctx.updateResult('mail.list', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the store went offline',
  });

  try {
    await ctx.user.click(page.getByRole('button', { name: 'Forget for good' }));

    await waitFor(() => {
      expect(page.queryByRole('dialog')).toBeNull();
    });

    expect(page.queryByText('Morning ferry')).toBeNull();
    expect(page.getByText('Evening ferry')).toBeVisible();
  } finally {
    refresh.resolve();
  }

  await page.findByText(/The mail did not load/u);

  expect(page.queryByText('Morning ferry')).toBeNull();
  expect(page.queryByText('pier@example.org')).toBeNull();
  expect(page.getByText('Evening ferry')).toBeVisible();
});

test('it keeps the mail on screen until the unread mail arrives', async () => {
  const ctx = setupTest();

  ctx.updateValue('mail.list', {
    mails: [buildMockListedMail({ subject: 'Herb seeds', isUnread: false })],
    next: null,
  });

  const rendered = ctx.renderPage();

  const subject = await rendered.findByText('Herb seeds');

  const gate = ctx.hold('mail.list');

  ctx.updateValue('mail.list', { mails: [], next: null });

  await ctx.user.click(rendered.getByRole('checkbox', { name: 'Unread only' }));

  expect(subject).toBeVisible();
  expect(rendered.queryByText('No unread mail.')).toBeNull();

  gate.resolve();

  await rendered.findByText('No unread mail.');

  expect(subject).not.toBeInTheDocument();
});
