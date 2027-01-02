import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import invariant from 'tiny-invariant';
import type { PromptEnd } from '../../system/passkeys/types.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { googleModule } from './google-module.ts';
import { GooglePage } from './google-page.tsx';
import { buildMockGoogleAccount } from './test-utils/build-mock-google-account.ts';

// A nixie with a web address and a client, and no account yet.
function setupTest() {
  const stub = buildStubNixie({
    'google.read-setup': {
      returnURL: 'https://nixie.example/sign-in/return',
      origin: 'https://nixie.example',
      clientID: 'pear.apps.googleusercontent.com',
    },
    'google.list-accounts': { accounts: [], forgotten: [] },
    'google.set-client': { clientID: 'pear.apps.googleusercontent.com' },
    'google.remove-client': null,
    'google.connect': {
      authorizeURL: 'https://accounts.example/sign-in?state=pear',
      expiresAtMs: 1_800_000_600_000,
    },
    'google.turn-off': null,
    'google.turn-on': null,
    'google.forget-account': null,
  });

  // What the passkey sheet does once it opens. You close it, until a test says otherwise.
  const sheet: { open: () => PromptEnd } = { open: () => ({ kind: 'cancelled' }) };
  const leave = spyOn(globalThis.location, 'assign').mockImplementation(() => {});

  onTestFinished(() => {
    leave.mockRestore();
  });

  const nixie = {
    ...stub.nixie,
    passkeys: {
      ...stub.nixie.passkeys,
      prompts: { ...stub.nixie.passkeys.prompts, tap: () => Promise.resolve(sheet.open()) },
    },
  };

  return {
    ...stub,
    sheet,
    leave,
    user: userEvent.setup(),
    renderPage: () => render(<GooglePage />, { nixie, modules: [googleModule] }),
    readChanges: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => [call.operation, call.input]),
  };
}

test('it lists the steps in the console until a client is set, and connects no account before that', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = ctx.renderPage();

  const steps = await page.findByRole('list', { name: 'Setup steps' });

  expect({
    steps: [...steps.children].map((step) => step.getAttribute('aria-label')),
    publishing: within(steps).getByRole('listitem', { name: 'Publish the app' }).textContent,
    warning: within(steps).getByText(/Google may first say that it hasn't verified the app/u),
    connect: within(steps).getByRole('button', { name: 'Connect a Google account' }),
    accounts: page.getByText('No account is connected yet.'),
  }).toStrictEqual({
    steps: [
      'Create a Google Cloud project',
      'Turn on the APIs',
      'Fill in the consent screen',
      'Publish the app',
      'Create a web client',
      'Connect an account',
    ],
    publishing:
      "Publish the appChoose External, then publish the app with no test users. While it's in testing, Google ends each sign-in after 7 days. nixie asks for all of Drive, so connect Google again after you publish.Audience",
    warning: expect.anything(),
    connect: expect.toSatisfy((button: HTMLButtonElement) => button.disabled),
    accounts: expect.anything(),
  });
});

test("it links each step to the page of Google's console that it names", async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = ctx.renderPage();

  const steps = await page.findByRole('list', { name: 'Setup steps' });

  const links = within(steps).getAllByRole('link');

  expect(within(page.getByRole('list', { name: 'Google APIs' })).getAllByRole('link')).toHaveLength(
    5,
  );

  expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toStrictEqual([
    ['Create a project', 'https://console.cloud.google.com/projectcreate'],
    ['Gmail API', 'https://console.cloud.google.com/apis/library/gmail.googleapis.com'],
    [
      'Google Calendar API',
      'https://console.cloud.google.com/apis/library/calendar-json.googleapis.com',
    ],
    ['Google Drive API', 'https://console.cloud.google.com/apis/library/drive.googleapis.com'],
    ['Google Docs API', 'https://console.cloud.google.com/apis/library/docs.googleapis.com'],
    ['Google Sheets API', 'https://console.cloud.google.com/apis/library/sheets.googleapis.com'],
    ['Branding', 'https://console.cloud.google.com/auth/branding'],
    ['Audience', 'https://console.cloud.google.com/auth/audience'],
    ['Clients', 'https://console.cloud.google.com/auth/clients'],
  ]);
});

test('it says how to set a web address when nixie has none, and connects no account', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: null,
    origin: null,
    clientID: 'pear.apps.googleusercontent.com',
  });

  const page = ctx.renderPage();

  const alert = await page.findByRole('alert');

  expect({
    title: within(alert).getByText('Set your web address before signing in'),
    instructions: within(alert).getByText(/Google needs a return address/u).textContent,
    connect: page.getByRole('button', { name: 'Connect a Google account' }),
    addresses: page.queryAllByRole('button', { name: 'Copy' }),
  }).toStrictEqual({
    title: expect.anything(),
    instructions:
      'Google needs a return address. Set NIXIE_ORIGIN to the HTTPS address you use to open nixie, then restart nixie and reload this page.',
    connect: expect.toSatisfy((button: HTMLButtonElement) => button.disabled),
    addresses: [],
  });
});

test.each([
  ['Return address', 'https://nixie.example/sign-in/return'],
  ['Web origin', 'https://nixie.example'],
])('it copies the %s', async (label, address) => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const group = await page.findByRole('group', { name: label });

  await ctx.user.click(within(group).getByRole('button', { name: 'Copy' }));

  await within(group).findByText('Copied.');

  await expect(navigator.clipboard.readText()).resolves.toBe(address);
});

test('it tells you to copy an address yourself when the browser refuses', async () => {
  const ctx = setupTest();
  const refuse = spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('refused'));

  onTestFinished(() => {
    refuse.mockRestore();
  });

  const page = ctx.renderPage();

  const group = await page.findByRole('group', { name: 'Return address' });

  await ctx.user.click(within(group).getByRole('button', { name: 'Copy' }));

  await expect(within(group).findByRole('alert')).resolves.toHaveTextContent(
    'Your browser did not copy it. It is selected, so copy it yourself.',
  );
});

test('it saves the client that you paste without the spaces around it, then lets you connect', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = ctx.renderPage();

  const id = await page.findByLabelText('Client ID');

  await ctx.user.type(id, ' pear.apps.googleusercontent.com ');
  await ctx.user.type(page.getByLabelText('Client secret'), ' plum-plum-plum ');

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: 'pear.apps.googleusercontent.com',
  });

  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByText('nixie signs you in with the client pear.apps.googleusercontent.com.');

  expect({
    changes: ctx.readChanges(),
    steps: page.queryByRole('list', { name: 'Setup steps' }),
    connect: page.getByRole('button', { name: 'Connect a Google account' }),
  }).toStrictEqual({
    changes: [
      [
        'google.set-client',
        { clientID: 'pear.apps.googleusercontent.com', clientSecret: 'plum-plum-plum' },
      ],
    ],
    steps: null,
    connect: expect.toSatisfy((button: HTMLButtonElement) => !button.disabled),
  });
});

test('it drops the secret once nixie has it, also while the page still shows the steps', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = ctx.renderPage();

  const id = await page.findByLabelText('Client ID');

  const secret = page.getByLabelText('Client secret');

  await ctx.user.type(id, 'pear.apps.googleusercontent.com');
  await ctx.user.type(secret, 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));

  await waitFor(() => {
    expect(secret).toHaveValue('');
  });
});

test('it keeps no save that holds the secret, also while the page still shows the steps', async () => {
  const ctx = setupTest();

  const queryClient = new QueryClient();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = render(
    <QueryClientProvider client={queryClient}>
      <GooglePage />
    </QueryClientProvider>,
    { nixie: ctx.nixie },
  );

  const id = await page.findByLabelText('Client ID');

  await ctx.user.type(id, 'pear.apps.googleusercontent.com');
  await ctx.user.type(page.getByLabelText('Client secret'), 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));

  await waitFor(() => {
    expect({
      saved: ctx.readChanges().map(([name]) => name),
      kept: queryClient.getMutationCache().getAll().length,
    }).toStrictEqual({ saved: ['google.set-client'], kept: 0 });
  });
});

test('it shows the client that is set when another one got there first', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = ctx.renderPage();

  const id = await page.findByLabelText('Client ID');

  await ctx.user.type(id, 'pear.apps.googleusercontent.com');
  await ctx.user.type(page.getByLabelText('Client secret'), 'plum-plum-plum');

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: 'fern.apps.googleusercontent.com',
  });

  ctx.updateResult('google.set-client', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'client-in-use', by: 'account' },
    sentence: 'A Google account uses this client. Forget every account first.',
  });

  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));

  await expect(
    page.findByText('nixie signs you in with the client fern.apps.googleusercontent.com.'),
  ).resolves.toBeVisible();
});

test('it keeps what you pasted, and says why, when nixie refuses the client', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  ctx.updateResult('google.set-client', {
    kind: 'invalid',
    issues: [{ path: ['clientID'], message: 'paste the client ID' }],
  });

  const page = ctx.renderPage();

  const id = await page.findByLabelText('Client ID');

  await ctx.user.type(id, 'pear');
  await ctx.user.type(page.getByLabelText('Client secret'), 'plum-plum-plum');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));

  await expect(page.findByRole('alert')).resolves.toHaveTextContent(
    'The client was not saved. nixie refused it: paste the client ID.',
  );

  expect(page.getByLabelText('Client secret')).toHaveValue('plum-plum-plum');
});

test("it asks for your passkey before you leave for Google's page", async () => {
  const ctx = setupTest();
  const leftAtTap: number[] = [];

  ctx.updateResult('google.connect', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  ctx.sheet.open = () => {
    leftAtTap.push(ctx.leave.mock.calls.length);

    ctx.updateValue('google.connect', {
      authorizeURL: 'https://accounts.example/sign-in?state=pear',
      expiresAtMs: 1_800_000_600_000,
    });

    return { kind: 'answered', response: { id: 'fern' }, credentialID: 'fern', derived: null };
  };

  const page = ctx.renderPage();

  const connect = await page.findByRole('button', { name: 'Connect a Google account' });

  await ctx.user.click(connect);

  await waitFor(() => {
    expect(ctx.leave).toHaveBeenCalled();
  });

  expect({ taps: ctx.askedTaps, leftAtTap, left: ctx.leave.mock.calls }).toStrictEqual({
    taps: [{ kind: 'act', operation: 'google.connect', input: {} }],
    leftAtTap: [0],
    left: [['https://accounts.example/sign-in?state=pear']],
  });
});

test('it opens the sign-in page without keeping its address in the mutation cache', async () => {
  const ctx = setupTest();

  const queryClient = new QueryClient();

  const cache = queryClient.getMutationCache();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <GooglePage />
    </QueryClientProvider>,
    { nixie: ctx.nixie },
  );

  const connect = await page.findByRole('button', { name: 'Connect a Google account' });

  await ctx.user.click(connect);

  await waitFor(() => {
    expect(cache.getAll()[0]?.state.status).toBe('success');
  });

  expect(ctx.leave.mock.calls).toStrictEqual([['https://accounts.example/sign-in?state=pear']]);

  const [mutation] = cache.getAll();

  invariant(mutation !== undefined, 'the cache holds the sign-in mutation');

  expect(mutation.state.data).toBeUndefined();
});

test('it stays on the page when you close the passkey sheet', async () => {
  const ctx = setupTest();

  ctx.updateResult('google.connect', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  const page = ctx.renderPage();

  const connect = await page.findByRole('button', { name: 'Connect a Google account' });

  await ctx.user.click(connect);

  const alert = await page.findByRole('alert');

  expect({ alert: alert.textContent, left: ctx.leave.mock.calls }).toStrictEqual({
    alert: 'The sign-in did not start. You closed the passkey sheet, so nothing changed.',
    left: [],
  });
});

test('it signs in again to the account that you pick', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [
      buildMockGoogleAccount(),
      buildMockGoogleAccount({ accountID: 'account-2', address: 'robin@garden.example' }),
    ],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const row = await page.findByRole('listitem', { name: 'robin@garden.example' });

  await ctx.user.click(within(row).getByRole('button', { name: 'Sign in again' }));

  await waitFor(() => {
    expect(ctx.leave).toHaveBeenCalled();
  });

  const signIns = ctx.calls.filter((call) => call.operation === 'google.connect');

  // nixie refuses a sign-in that comes with a clientActionID.
  expect(signIns).toStrictEqual([
    { operation: 'google.connect', input: { accountID: 'account-2' } },
  ]);
});

test('it says why nixie removes no client while an account uses it', async () => {
  const ctx = setupTest();

  ctx.updateResult('google.remove-client', {
    kind: 'refused',
    actionID: 'action-1',
    refusal: { kind: 'client-in-use', by: 'account' },
    sentence: 'A Google account uses this client. Forget every account first.',
  });

  const page = ctx.renderPage();

  const remove = await page.findByRole('button', { name: 'Remove the client' });

  await ctx.user.click(remove);
  await ctx.user.click(page.getByRole('button', { name: 'Remove it' }));

  await expect(page.findByRole('alert')).resolves.toHaveTextContent(
    'The client was not removed. A Google account uses this client. Forget every account first.',
  );
});

test('it removes the client only once you confirm it, then lists the steps again', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const remove = await page.findByRole('button', { name: 'Remove the client' });

  await ctx.user.click(remove);

  const before = ctx.readChanges();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  await ctx.user.click(page.getByRole('button', { name: 'Remove it' }));
  await page.findByRole('list', { name: 'Setup steps' });

  expect([before, ctx.readChanges()]).toStrictEqual([[], [['google.remove-client', {}]]]);
});

test('it shows what each account may be used for, and which tools a missing permission holds back', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [
      buildMockGoogleAccount({
        permissions: {
          gmail: 'granted',
          calendar: 'left-out',
          'calendar-list': 'left-out',
          drive: 'api-off',
        },
      }),
    ],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const details = await page.findByText('Account details');

  await ctx.user.click(details);

  const list = await page.findByRole('list', { name: 'Permissions' });

  expect(
    within(list)
      .getAllByRole('listitem')
      .map((item) => item.textContent),
  ).toStrictEqual([
    'GmailGranted',
    "Calendar eventsMissingYou left it out on Google's page. This holds back every Calendar tool except the list of calendars. Sign in again to grant it.",
    "List of calendarsMissingYou left it out on Google's page. This holds back the list of calendars. Sign in again to grant it.",
    'DriveMissingIts API is off in your Google project. This holds back every Drive tool. Turn the API on, then sign in again.',
  ]);
});

test('it shows the short ID of an account, which the health of nixie names it by', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [buildMockGoogleAccount({ shortID: 'gac_8s1d' })],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const row = await page.findByRole('listitem', { name: 'sam@garden.example' });

  await ctx.user.click(within(row).getByText('Account details'));

  expect(within(row).getByText('gac_8s1d')).toBeInTheDocument();
});

test('it shows how an account stands, when it broke and when it last worked', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [
      buildMockGoogleAccount({
        state: 'ended',
        brokenSinceMs: 1_800_000_000_000,
        lastWorkedAtMs: 1_799_990_000_000,
      }),
    ],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const row = await page.findByRole('listitem', { name: 'sam@garden.example' });

  await ctx.user.click(within(row).getByText('Account details'));

  expect({
    state: within(row).getByText('Google ended its sign-in. Sign in again.'),
    times: [...row.querySelectorAll('time')].map((time) => time.dateTime),
  }).toStrictEqual({
    state: expect.anything(),
    times: ['2027-01-15T08:00:00.000Z', '2027-01-15T05:13:20.000Z'],
  });
});

test.each([
  [true, 'Turn off', 'google.turn-off', 'Turn on'],
  [false, 'Turn on', 'google.turn-on', 'Turn off'],
])(
  'it turns an account whose isOn is %p the other way on one press',
  async (isOn, label, operation, next) => {
    const ctx = setupTest();

    ctx.updateValue('google.list-accounts', {
      accounts: [buildMockGoogleAccount({ isOn })],
      forgotten: [],
    });

    const page = ctx.renderPage();

    const button = await page.findByRole('button', { name: label });

    ctx.updateValue('google.list-accounts', {
      accounts: [buildMockGoogleAccount({ isOn: !isOn })],
      forgotten: [],
    });

    await ctx.user.click(button);
    await page.findByRole('button', { name: next });

    expect(ctx.readChanges()).toStrictEqual([[operation, { accountID: 'account-1' }]]);
  },
);

test('it leaves an account off when your passkey does not allow turning it on', async () => {
  const ctx = setupTest();

  ctx.updateResult('google.turn-on', { kind: 'needs-tap', level: 'recent', hasPasskey: true });

  ctx.updateValue('google.list-accounts', {
    accounts: [buildMockGoogleAccount({ isOn: false })],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const button = await page.findByRole('button', { name: 'Turn on' });

  await ctx.user.click(button);

  await expect(page.findByRole('alert')).resolves.toHaveTextContent(
    'The account is still off. You closed the passkey sheet, so nothing changed.',
  );
});

test("it forgets an account once you confirm it, then shows the erasure apart from Google's answer", async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  const page = ctx.renderPage();

  const details = await page.findByText('Account details');

  await ctx.user.click(details);

  const forget = await page.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const before = ctx.readChanges();
  const confirm = page.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  ctx.updateValue('google.list-accounts', {
    accounts: [],
    forgotten: [{ googleAnswer: 'waiting' }],
  });

  await ctx.user.click(confirm);

  const list = await page.findByRole('list', { name: 'Forgotten accounts' });

  expect({
    before,
    changes: ctx.readChanges(),
    lines: [...list.children].map((line) => line.textContent),
  }).toStrictEqual({
    before: [],
    changes: [['google.forget-account', { accountID: 'account-1' }]],
    lines: [
      "nixie erased an account that you forgot.Google hasn't answered yet. nixie keeps asking it to end the sign-in.",
    ],
  });
});

test('it warns of older backups once an account is forgotten, and not before', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  const page = ctx.renderPage();

  const details = await page.findByText('Account details');

  await ctx.user.click(details);

  const forget = await page.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);

  const confirm = page.getByRole('button', { name: 'Forget for good' });

  await waitFor(() => {
    expect(confirm).toBeEnabled();
  });

  const early = page.queryByText(
    'Restoring an older backup can bring it back. Delete older backups to prevent that.',
  );

  ctx.updateValue('google.list-accounts', {
    accounts: [],
    forgotten: [{ googleAnswer: 'waiting' }],
  });

  await ctx.user.click(confirm);
  await page.findByRole('list', { name: 'Forgotten accounts' });

  expect([
    early,
    page.queryByText(
      'Restoring an older backup can bring it back. Delete older backups to prevent that.',
    ),
  ]).toStrictEqual([null, expect.anything()]);
});

test('it keeps an account when you change your mind about the forget', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  const page = ctx.renderPage();

  const details = await page.findByText('Account details');

  await ctx.user.click(details);

  const forget = await page.findByRole('button', { name: 'Forget' });

  await ctx.user.click(forget);
  await ctx.user.click(page.getByRole('button', { name: 'Keep' }));

  await expect(page.findByRole('button', { name: 'Forget' })).resolves.toBeVisible();

  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it says that the accounts did not load, and loads them on a press', async () => {
  const ctx = setupTest();

  ctx.updateResult('google.list-accounts', {
    kind: 'failed',
    actionID: 'action-1',
    reason: 'the list broke',
  });

  const page = ctx.renderPage();

  const again = await page.findByRole('button', { name: 'Try again' });

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  await ctx.user.click(again);

  await expect(page.findByRole('listitem', { name: 'sam@garden.example' })).resolves.toBeVisible();
});

test('it takes you straight to the client ID when you already have a web client', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: null,
  });

  const page = ctx.renderPage();

  const trigger = await page.findByRole('button', { name: 'I have a client' });

  await ctx.user.click(trigger);

  expect(page.getByLabelText('Client ID')).toHaveFocus();
});

test('it lets you revisit the console instructions without clearing the saved client', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const trigger = await page.findByRole('button', { name: 'Show setup steps' });

  await ctx.user.click(trigger);

  expect(within(page.getByRole('list', { name: 'Setup steps' })).getAllByRole('link')).toHaveLength(
    9,
  );

  expect(page.getAllByRole('group', { name: 'Return address' })).toHaveLength(1);
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it stops a repeat sign-in too when Google has no return address', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.read-setup', {
    clientID: 'peach.example',
    returnURL: null,
    origin: null,
  });

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  const page = ctx.renderPage();

  await page.findByRole('alert');

  await expect(page.findByRole('button', { name: 'Sign in again' })).resolves.toBeDisabled();
});

test('it lets you replace the secret while an account still needs the same client', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [buildMockGoogleAccount({ isOn: false })],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const trigger = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(trigger);

  const id = page.getByLabelText('Client ID');

  await ctx.user.type(page.getByLabelText('Client secret'), ' maple-orchard ');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByText('Client saved.');

  expect(id).toHaveAttribute('readonly');
  expect(page.getByRole('button', { name: 'Remove the client' })).toBeDisabled();

  expect(ctx.readChanges()).toStrictEqual([
    [
      'google.set-client',
      { clientID: 'pear.apps.googleusercontent.com', clientSecret: 'maple-orchard' },
    ],
  ]);
});

test('it discards a replacement and its secret when you cancel', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const trigger = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(trigger);
  await ctx.user.clear(page.getByLabelText('Client ID'));
  await ctx.user.type(page.getByLabelText('Client ID'), 'papaya.example');
  await ctx.user.type(page.getByLabelText('Client secret'), 'garden-walk');
  await ctx.user.click(page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(page.getByRole('button', { name: 'Change client' }));

  expect(page.getByLabelText('Client ID')).toHaveValue('pear.apps.googleusercontent.com');
  expect(page.getByLabelText('Client secret')).toHaveValue('');
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it puts the focus on keeping the client and lets Escape dismiss removal', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const remove = await page.findByRole('button', { name: 'Remove the client' });

  await ctx.user.click(remove);
  await ctx.user.keyboard('{Escape}');

  expect(page.queryByRole('dialog', { name: 'Remove the client?' })).toBeNull();
  expect(remove).toHaveFocus();
  expect(ctx.readChanges()).toStrictEqual([]);
});

test('it keeps the same editor when the account list recovers during a change', async () => {
  const ctx = setupTest();

  ctx.updateResult('google.list-accounts', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the list broke',
  });

  const page = ctx.renderPage();

  const retry = await page.findByRole('button', { name: 'Try again' });

  await ctx.user.click(page.getByRole('button', { name: 'Change client' }));
  await ctx.user.type(page.getByLabelText('Client secret'), 'sprout-lace');

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  await ctx.user.click(retry);
  await page.findByRole('list', { name: 'Google accounts' });

  expect(page.getByLabelText('Client ID')).toHaveAttribute('readonly');
  expect(page.getByLabelText('Client secret')).toHaveValue('sprout-lace');
});

test('it blocks removal until a pending client save finishes', async () => {
  const ctx = setupTest();
  const gate = ctx.hold('google.set-client');
  const page = ctx.renderPage();

  const edit = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(edit);
  await ctx.user.type(page.getByLabelText('Client secret'), 'orchard-fig');
  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));

  const remove = page.getByRole('button', { name: 'Remove the client' });

  expect(remove).toBeDisabled();
  expect(page.getByRole('button', { name: 'Connect a Google account' })).toBeDisabled();
  expect(page.getByRole('button', { name: 'Cancel' })).toBeDisabled();

  gate.resolve();

  await page.findByText('Client saved.');

  expect(remove).toBeEnabled();
  expect(page.getByRole('button', { name: 'Connect a Google account' })).toBeEnabled();
});

test('it prevents a replacement ID when the account list recovers with an account', async () => {
  const ctx = setupTest();

  ctx.updateResult('google.list-accounts', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'the list broke',
  });

  const page = ctx.renderPage();

  const retry = await page.findByRole('button', { name: 'Try again' });

  await ctx.user.click(page.getByRole('button', { name: 'Change client' }));
  await ctx.user.clear(page.getByLabelText('Client ID'));
  await ctx.user.type(page.getByLabelText('Client ID'), 'citron.example');
  await ctx.user.type(page.getByLabelText('Client secret'), 'bay-tree');

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  await ctx.user.click(retry);
  await page.findByRole('list', { name: 'Google accounts' });

  expect(page.getByLabelText('Client ID')).toHaveAttribute('aria-invalid', 'true');
  expect(page.getByRole('button', { name: 'Save the client' })).toBeDisabled();
});

test('it changes an unused client without removing the previous one first', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const edit = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(edit);
  await ctx.user.clear(page.getByLabelText('Client ID'));
  await ctx.user.type(page.getByLabelText('Client ID'), 'nectarine.example');
  await ctx.user.type(page.getByLabelText('Client secret'), 'seedling-pine');

  ctx.updateValue('google.set-client', { clientID: 'nectarine.example' });

  ctx.updateValue('google.read-setup', {
    returnURL: 'https://nixie.example/sign-in/return',
    origin: 'https://nixie.example',
    clientID: 'nectarine.example',
  });

  await ctx.user.click(page.getByRole('button', { name: 'Save the client' }));
  await page.findByText('nixie signs you in with the client nectarine.example.');

  expect(ctx.readChanges()).toStrictEqual([
    ['google.set-client', { clientID: 'nectarine.example', clientSecret: 'seedling-pine' }],
  ]);
});

test('it shows the account that will need a new sign-in before opening its details', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [
      buildMockGoogleAccount({ endsAtMs: 1_800_000_120_000 }),
      buildMockGoogleAccount({
        accountID: 'account-2',
        address: 'hazel@field.example',
        isOn: false,
      }),
    ],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const first = await page.findByRole('listitem', { name: 'sam@garden.example' });

  const second = page.getByRole('listitem', { name: 'hazel@field.example' });

  expect(within(first).getByRole('button', { name: 'Turn off' })).toBeVisible();
  expect(within(first).getByText(/sign-in ends within 3 days/u)).toBeVisible();
  expect(within(second).getByText('Off')).toBeVisible();
});

test('it blocks repeat sign-in until the setup loads after a failure', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  ctx.updateResult('google.read-setup', {
    kind: 'failed',
    actionID: 'action-2',
    reason: 'setup unavailable',
  });

  const page = ctx.renderPage();

  const retry = await page.findByRole('button', { name: 'Try again' });
  const signIn = await page.findByRole('button', { name: 'Sign in again' });

  const blocked = signIn.hasAttribute('disabled');

  ctx.updateValue('google.read-setup', {
    clientID: 'pear.example',
    returnURL: 'https://tree.example/return',
    origin: 'https://tree.example',
  });

  await ctx.user.click(retry);
  await page.findByRole('button', { name: 'Change client' });

  expect(blocked).toBeTrue();
  expect(signIn).toBeEnabled();
});

test('it blocks both sign-in paths during a client edit until cancellation', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  const page = ctx.renderPage();

  const edit = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(edit);

  const connect = page.getByRole('button', { name: 'Connect a Google account' });
  const signIn = page.getByRole('button', { name: 'Sign in again' });
  const blocked = [connect.hasAttribute('disabled'), signIn.hasAttribute('disabled')];

  await ctx.user.click(page.getByRole('button', { name: 'Cancel' }));

  expect(blocked).toStrictEqual([true, true]);
  expect(connect).toBeEnabled();
  expect(signIn).toBeEnabled();
});

test.each([
  ['apple.example', 'nixie signs you in with the client apple.example.'],
  [null, 'The saved client was removed.'],
] as const)(
  'it preserves a draft and blocks saving when the current client changes to %p',
  async (clientID, message) => {
    const ctx = setupTest();

    const queryClient = new QueryClient();

    const page = render(
      <QueryClientProvider client={queryClient}>
        <GooglePage />
      </QueryClientProvider>,
      { nixie: ctx.nixie },
    );

    const edit = await page.findByRole('button', { name: 'Change client' });

    await ctx.user.click(edit);
    await ctx.user.clear(page.getByLabelText('Client ID'));
    await ctx.user.type(page.getByLabelText('Client ID'), 'sapling.example');
    await ctx.user.type(page.getByLabelText('Client secret'), 'garden-pond');

    ctx.updateValue('google.read-setup', {
      clientID,
      returnURL: 'https://tree.example/return',
      origin: 'https://tree.example',
    });

    await queryClient.invalidateQueries();
    await page.findByText(message);

    expect(page.getByLabelText('Client ID')).toHaveValue('sapling.example');
    expect(page.getByLabelText('Client secret')).toHaveValue('garden-pond');
    expect(page.getByRole('alert')).toHaveTextContent('The client changed while you were editing');
    expect(page.getByRole('button', { name: 'Save the client' })).toBeDisabled();
    expect(ctx.readChanges()).toStrictEqual([]);
  },
);

test('it shows the replacement after cancelling an outdated draft', async () => {
  const ctx = setupTest();

  const queryClient = new QueryClient();

  const page = render(
    <QueryClientProvider client={queryClient}>
      <GooglePage />
    </QueryClientProvider>,
    { nixie: ctx.nixie },
  );

  const edit = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(edit);
  await ctx.user.type(page.getByLabelText('Client secret'), 'pool-sprout');

  ctx.updateValue('google.read-setup', {
    clientID: 'lime.example',
    returnURL: 'https://tree.example/return',
    origin: 'https://tree.example',
  });

  await queryClient.invalidateQueries();
  await page.findByRole('alert');
  await ctx.user.click(page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(page.getByRole('button', { name: 'Change client' }));

  expect(page.getByLabelText('Client ID')).toHaveValue('lime.example');
  expect(page.getByLabelText('Client secret')).toHaveValue('');
  expect(ctx.readChanges()).toStrictEqual([]);
});

test.each([
  { account: {}, mark: null },
  { account: { isOn: false }, mark: 'Off' },
  { account: { state: 'ended' as const }, mark: 'Ended' },
  { account: { state: 'failing' as const }, mark: 'Retrying' },
])('it marks an account as $mark', async (row) => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', {
    accounts: [buildMockGoogleAccount(row.account)],
    forgotten: [],
  });

  const page = ctx.renderPage();

  const item = await page.findByRole('listitem', { name: 'sam@garden.example' });

  const name = within(item).getByRole('heading', { name: 'sam@garden.example' });

  expect(name.nextElementSibling?.textContent ?? null).toBe(row.mark);
});

test('it opens the client form on its ID, and gives the focus back when you cancel', async () => {
  const ctx = setupTest();
  const page = ctx.renderPage();

  const change = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(change);

  const isOnID = page.getByLabelText('Client ID') === document.activeElement;

  await ctx.user.click(page.getByRole('button', { name: 'Cancel' }));

  expect(isOnID).toBeTrue();
  expect(change).toHaveFocus();
});

test('it opens the client form on the secret while an account uses the client', async () => {
  const ctx = setupTest();

  ctx.updateValue('google.list-accounts', { accounts: [buildMockGoogleAccount()], forgotten: [] });

  const page = ctx.renderPage();

  await page.findByRole('list', { name: 'Google accounts' });

  const change = await page.findByRole('button', { name: 'Change client' });

  await ctx.user.click(change);

  expect(page.getByLabelText('Client secret')).toHaveFocus();
});
