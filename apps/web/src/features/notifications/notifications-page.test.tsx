import { expect, test } from 'bun:test';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, waitFor, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildOperationQuery } from '../../system/act/build-operation-query.ts';
import { MicrophoneContext } from '../../system/microphone/microphone-context.ts';
import { buildStubMicrophone } from '../../system/test-utils/build-stub-microphone.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NotificationsPage } from './notifications-page.tsx';
import { PermissionsPage } from './permissions-page.tsx';
import { createStubPush } from './test-utils/create-stub-push.ts';
import type { NotificationsRead } from './types.ts';

function setupTest(
  read: Partial<NotificationsRead> = {},
  permission: PermissionState | 'unsupported' = 'prompt',
) {
  const notifications: NotificationsRead = {
    publicKey: 'orchard-key',
    isOn: false,
    quietHours: null,
    ...read,
  };

  const stub = buildStubNixie({
    'notifications.read': notifications,
    'notifications.turn-on': null,
    'notifications.turn-off': null,
    'notifications.change-settings': null,
  });

  const microphone = buildStubMicrophone({ permission, answer: 'allow' });
  const stubPush = createStubPush();

  return {
    ...stubPush,
    microphone,
    stub,
    user: userEvent.setup(),
    findToggle: (page: ReturnType<typeof renderWithRouter>) =>
      waitFor(() => {
        const toggle = page.getByRole('switch', { name: 'Notifications' });

        expect(toggle).toBeEnabled();

        return toggle;
      }),
    openNotices: () => renderWithRouter(<NotificationsPage />, { nixie: stub.nixie }),
    open: () =>
      renderWithRouter(
        <MicrophoneContext value={microphone.microphone}>
          <PermissionsPage push={stubPush.push} />
        </MicrophoneContext>,
        { nixie: stub.nixie },
      ),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it registers the browser with nixie when you turn notices on', async () => {
  const ctx = setupTest();
  const page = ctx.open();

  const turnOn = await ctx.findToggle(page);

  await ctx.user.click(turnOn);
  await page.findByText('Notices are on for this browser.');

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'notifications.turn-on',
      input: {
        endpoint: 'https://push.example.test/send/shed-tablet',
        keys: { p256dh: 'shed-tablet-key', auth: 'shed-tablet-secret' },
      },
    },
  ]);
});

test('it sends the registration that the browser holds to nixie on a visit, before it says on', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  const page = ctx.open();

  await page.findByText('Notices are on for this browser.');

  expect(ctx.readPresses().map((press) => press.operation)).toStrictEqual([
    'notifications.turn-on',
  ]);
});

test('it lets you unsubscribe even when nixie refuses the registration refresh', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  ctx.stub.updateResult('notifications.turn-on', {
    kind: 'refused',
    actionID: 'action-refused',
    refusal: { code: 'no-session' },
    sentence: 'Only a browser that is signed in can turn notifications on.',
  });

  const page = ctx.open();

  const turnOn = await ctx.findToggle(page);

  expect(turnOn).toHaveAttribute('aria-checked', 'true');

  await expect(page.findByRole('alert')).resolves.toHaveTextContent('This browser is subscribed');

  await ctx.user.click(turnOn);

  await waitFor(() => {
    expect(ctx.browser.held).toStrictEqual({ kind: 'off' });

    expect(ctx.readPresses().at(-1)).toStrictEqual({
      operation: 'notifications.turn-off',
      input: {},
    });
  });
});

test('it drops a registration made with another key, and offers to turn on', async () => {
  const ctx = setupTest();

  await ctx.push.register('meadow-key');

  const page = ctx.open();

  await ctx.findToggle(page);

  expect([ctx.browser.held, ctx.readPresses()]).toStrictEqual([{ kind: 'off' }, []]);
});

test.each([
  {
    name: 'an iPhone outside the Home Screen',
    held: { kind: 'install' } as const,
    text: 'In Safari, tap Share, then Add to Home Screen. Turn on Open as Web App if shown, then open nixie from its icon.',
  },
  {
    name: 'a blocked Home Screen app',
    held: { kind: 'blocked-app' } as const,
    text: 'Open Settings, then Notifications. Select nixie and turn on Allow Notifications.',
  },
  {
    name: 'a browser with no web push',
    held: { kind: 'unsupported' } as const,
    text: 'This browser cannot receive notices. Try another browser.',
  },
  {
    name: 'a browser that blocks nixie',
    held: { kind: 'blocked' } as const,
    text: 'This browser blocks notices from nixie. Allow them in its site settings.',
  },
])('it says what to do in $name, and disables the switch', async (row) => {
  const ctx = setupTest();

  ctx.browser.held = row.held;

  const page = ctx.open();

  await page.findByText(row.text);

  expect(page.getByRole('switch', { name: 'Notifications' })).toBeDisabled();
});

test('it reads the browser again on a press after it fails to say whether notices are on', async () => {
  const ctx = setupTest();

  ctx.reading.failure = new Error('the shed tablet has no storage left');

  const page = ctx.open();

  const alert = await page.findByRole('alert');

  const text = alert.textContent;

  ctx.reading.failure = null;

  await ctx.user.click(page.getByRole('button', { name: 'Try again' }));
  await ctx.findToggle(page);

  expect({ text, after: page.queryByRole('alert') }).toStrictEqual({
    text: 'Couldn’t check notifications.',
    after: null,
  });
});

test('it says that the browser blocks notices once you refuse its prompt', async () => {
  const ctx = setupTest();

  ctx.permission.answer = 'denied';

  const page = ctx.open();

  const turnOn = await ctx.findToggle(page);

  await ctx.user.click(turnOn);

  const shown = await page.findByText(
    'This browser blocks notices from nixie. Allow them in its site settings.',
  );

  expect([shown.tagName, ctx.readPresses()]).toStrictEqual(['P', []]);
});

test("it says that notices did not turn on when the browser's push service fails", async () => {
  const ctx = setupTest();

  ctx.service.failure = new DOMException('Registration failed', 'AbortError');

  const page = ctx.open();

  const turnOn = await ctx.findToggle(page);

  await ctx.user.click(turnOn);

  const alert = await page.findByRole('alert');

  expect([alert.textContent, page.queryByRole('switch', { name: 'Notifications' })]).toStrictEqual([
    'Notices did not turn on. Try again.',
    turnOn,
  ]);
});

test('it turns notices on at the second press when nixie refused the first', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('notifications.turn-on', { kind: 'stopped', hasBegun: true });

  const page = ctx.open();

  const turnOn = await ctx.findToggle(page);

  await ctx.user.click(turnOn);

  const alert = await page.findByRole('alert');

  const text = alert.textContent;

  ctx.stub.updateValue('notifications.turn-on', null);

  const again = await page.findByRole('button', { name: 'Try again' });

  await ctx.user.click(again);
  await page.findByText('Notices are on for this browser.');

  expect({ text, after: page.queryByRole('alert') }).toStrictEqual({
    text: expect.stringContaining('couldn’t confirm delivery'),
    after: null,
  });
});

test('it keeps the button, and says nothing went wrong, when you close the prompt of the browser', async () => {
  const ctx = setupTest();

  ctx.permission.answer = 'dismissed';

  const page = ctx.open();

  const turnOn = await ctx.findToggle(page);

  await ctx.user.click(turnOn);

  await waitFor(() => {
    expect(page.getByRole('switch', { name: 'Notifications' })).toBeEnabled();
  });

  expect([page.queryByRole('alert'), ctx.readPresses()]).toStrictEqual([null, []]);
});

test.each([
  ['another tab', () => globalThis.document.dispatchEvent(new Event('visibilitychange'))],
  ['a popover beside the page', () => globalThis.dispatchEvent(new Event('focus'))],
] as const)(
  'it offers to turn notices on once you unblocked nixie in %s',
  async (_name, comeBack) => {
    const ctx = setupTest();

    ctx.browser.held = { kind: 'blocked' };

    const page = ctx.open();

    await page.findByText(/^This browser blocks notices/u);

    ctx.browser.held = { kind: 'off' };

    await act(() => Promise.resolve(comeBack()));

    await waitFor(() => {
      expect(page.getByRole('switch', { name: 'Notifications' })).toBeEnabled();
    });
  },
);

test('it shows your quiet hours once you load a failed read again', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('notifications.read', { kind: 'stopped', hasBegun: false });

  const page = ctx.openNotices();

  const alert = await page.findByRole('alert');

  const text = alert.textContent;

  ctx.stub.updateValue('notifications.read', {
    publicKey: 'orchard-key',
    isOn: false,
    quietHours: null,
  });

  await ctx.user.click(page.getByRole('button', { name: 'Try again' }));
  await page.findByRole('form', { name: 'Quiet hours' });

  expect({ text, after: page.queryByRole('alert') }).toStrictEqual({
    text: expect.stringMatching(/^Your quiet hours did not load\. nixie is stopping/u),
    after: null,
  });
});

test('it keeps the hours you typed, and says so, when nixie does not take them', async () => {
  const ctx = setupTest();

  ctx.stub.updateResult('notifications.change-settings', { kind: 'stopped', hasBegun: false });

  const page = ctx.openNotices();

  const from = await page.findByLabelText('From');

  await ctx.user.type(from, '21:30');
  await ctx.user.type(page.getByLabelText('Until'), '06:15');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await expect(page.findByRole('alert')).resolves.toHaveTextContent(
    /^Your quiet hours did not change\. nixie is stopping/u,
  );

  expect(
    [from, page.getByLabelText('Until')].map((field) => field.getAttribute('value')),
  ).toStrictEqual(['21:30', '06:15']);
});

test('it saves your quiet hours, and clears them', async () => {
  const ctx = setupTest({ quietHours: { from: '22:00', until: '07:00' } });
  const page = ctx.openNotices();

  const element = await page.findByRole('form', { name: 'Quiet hours' });

  const form = within(element);

  await ctx.user.clear(form.getByLabelText('From'));
  await ctx.user.type(form.getByLabelText('From'), '21:30');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));
  await page.findByText('Every day from 21:30 to 07:00 the next day.');

  const clear = page.getByRole('button', { name: 'Clear' });

  await ctx.user.click(clear);

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'notifications.change-settings',
      input: { quietHours: { from: '21:30', until: '07:00' } },
    },
    { operation: 'notifications.change-settings', input: { quietHours: null } },
  ]);
});

test('it links to permissions from Notices and keeps only quiet hours there', async () => {
  const ctx = setupTest();
  const page = ctx.openNotices();

  await page.findByRole('form', { name: 'Quiet hours' });

  expect(page.getByRole('link', { name: 'Change device permissions' })).toHaveAttribute(
    'href',
    '/permissions',
  );

  expect(page.queryByRole('switch')).toBeNull();
});

test('it drops the subscription when you switch notifications off', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  const page = ctx.open();

  const toggle = await page.findByRole('switch', { name: 'Notifications', checked: true });

  await ctx.user.click(toggle);

  await waitFor(() => {
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  expect(ctx.browser.held).toStrictEqual({ kind: 'off' });
});

test('it releases the microphone at once and shows it as on until you block it in settings', async () => {
  const ctx = setupTest();
  const page = ctx.open();

  const toggle = await page.findByRole('switch', { name: 'Microphone' });

  await ctx.user.click(toggle);
  await ctx.user.click(toggle);
  await page.findByText(/^To turn it off/u);

  expect(ctx.microphone.readTracks().map((track) => track.readyState)).toStrictEqual(['ended']);
  expect(toggle).toHaveAttribute('aria-checked', 'true');

  act(() => {
    ctx.microphone.setPermission('denied');
  });

  expect(toggle).toHaveAttribute('aria-checked', 'false');
  expect(page.getByText(/^Microphone blocked/u)).toBeVisible();
});

test('it says when the browser hides microphone access without opening it to check', async () => {
  const ctx = setupTest({}, 'unsupported');
  const page = ctx.open();

  await page.findByText(/^This browser doesn’t report microphone access/u);

  expect(page.queryByRole('switch', { name: 'Microphone' })).toBeNull();
  expect(ctx.microphone.readRequests()).toStrictEqual([]);

  await ctx.user.click(page.getByRole('button', { name: 'Ask' }));

  await expect(
    page.findByRole('switch', { name: 'Microphone', checked: true }),
  ).resolves.toBeVisible();
});

test('it offers to unsubscribe while the notification settings cannot load', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  ctx.stub.updateResult('notifications.read', { kind: 'stopped', hasBegun: false });

  const page = ctx.open();

  const toggle = await page.findByRole('switch', { name: 'Notifications', checked: true });

  await ctx.user.click(toggle);

  await waitFor(() => {
    expect(ctx.browser.held).toStrictEqual({ kind: 'off' });
  });
});

test('it lets you retry removing the address after the browser stops receiving notifications', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  ctx.stub.updateResult('notifications.turn-off', { kind: 'stopped', hasBegun: true });

  const page = ctx.open();

  const toggle = await page.findByRole('switch', { name: 'Notifications', checked: true });

  await ctx.user.click(toggle);
  await page.findByText(/^This browser stopped notifications/u);

  expect(ctx.browser.held).toStrictEqual({ kind: 'off' });

  ctx.stub.updateValue('notifications.turn-off', null);

  await ctx.user.click(page.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(page.queryByRole('alert')).toBeNull();
  });

  expect(ctx.readPresses().map((press) => press.operation)).toStrictEqual([
    'notifications.turn-on',
    'notifications.turn-off',
    'notifications.turn-off',
  ]);
});

test('it can stop delivery before the registration refresh answers', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  const refresh = ctx.stub.hold('notifications.turn-on');
  const page = ctx.open();

  const toggle = await page.findByRole('switch', { name: 'Notifications', checked: true });

  await ctx.user.click(toggle);

  await waitFor(() => {
    expect(ctx.browser.held).toStrictEqual({ kind: 'off' });
  });

  refresh.resolve();

  await waitFor(() => {
    expect(ctx.readPresses().at(-1)?.operation).toBe('notifications.turn-off');
  });

  expect(toggle).toHaveAttribute('aria-checked', 'false');
});

test('it offers removal on a later visit when only nixie still holds the address', async () => {
  const ctx = setupTest({ isOn: true });
  const page = ctx.open();

  await page.findByText(/^This browser stopped notifications/u);

  ctx.stub.updateValue('notifications.read', {
    isOn: false,
    publicKey: 'orchard-key',
    quietHours: null,
  });

  await ctx.user.click(page.getByRole('button', { name: 'Try again' }));

  await waitFor(() => {
    expect(ctx.readPresses()).toStrictEqual([{ operation: 'notifications.turn-off', input: {} }]);
  });

  expect(page.queryByRole('alert')).toBeNull();
});

test('it lets you skip both prompts on the first visit', async () => {
  const ctx = setupTest();
  let continued = false;

  const page = renderWithRouter(
    <MicrophoneContext value={ctx.microphone.microphone}>
      <PermissionsPage
        push={ctx.push}
        onContinue={() => {
          continued = true;
        }}
      />
    </MicrophoneContext>,
    { nixie: ctx.stub.nixie },
  );

  const button = await page.findByRole('button', { name: 'Continue' });

  expect(button).toHaveAccessibleDescription(/skip both.*change.*later/iu);

  await ctx.user.click(button);

  expect([continued, ctx.microphone.readRequests(), ctx.readPresses()]).toStrictEqual([
    true,
    [],
    [],
  ]);
});

test('it distinguishes blocked notifications from allowed microphone access in this browser', async () => {
  const ctx = setupTest({}, 'granted');

  ctx.browser.held = { kind: 'blocked' };

  const page = ctx.open();

  await page.findByText(/^This browser blocks notices/u);

  expect(page.getByRole('switch', { name: 'Notifications' })).toHaveAccessibleDescription(
    /Blocked/u,
  );

  expect(page.getByRole('switch', { name: 'Microphone' })).toHaveAccessibleDescription(
    /Allowed.*site settings/u,
  );

  expect(page.getByRole('link', { name: 'Set quiet hours' })).toHaveAttribute('href', '/notices');
});

test('it shows which interruptions get through without a second privacy notice', async () => {
  const ctx = setupTest();
  const page = ctx.openNotices();

  const form = await page.findByRole('form', { name: 'Quiet hours' });

  expect(form).toHaveAccessibleDescription(/all devices.*Urgent messages.*calls/u);
  expect(page.queryByText(/lock screen/u)).toBeNull();
  expect(page.getByText('Quiet hours are off.')).toBeVisible();
});

test('it distinguishes the saved overnight hours from the hours being edited', async () => {
  const ctx = setupTest({ quietHours: { from: '22:00', until: '07:00' } });
  const page = ctx.openNotices();

  const from = await page.findByLabelText('From');

  await ctx.user.clear(from);
  await ctx.user.type(from, '21:30');

  expect(page.getByText('Every day from 22:00 to 07:00 the next day.')).toBeVisible();
  expect(page.getByText('Unsaved changes')).toBeVisible();
});

test('it asks for a different end time before saving equal quiet hours', async () => {
  const ctx = setupTest();
  const page = ctx.openNotices();

  const from = await page.findByLabelText('From');

  await ctx.user.type(from, '08:00');
  await ctx.user.type(page.getByLabelText('Until'), '08:00');

  expect(page.getByLabelText('Until')).toHaveAccessibleDescription(/different end time/u);
  expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('it shows the new daily schedule once nixie accepts it', async () => {
  const ctx = setupTest();
  const page = ctx.openNotices();

  const from = await page.findByLabelText('From');

  await ctx.user.type(from, '12:30');
  await ctx.user.type(page.getByLabelText('Until'), '13:15');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));

  await expect(page.findByText('Every day from 12:30 to 13:15.')).resolves.toBeVisible();

  expect(page.queryByText('Unsaved changes')).toBeNull();
});

test('it empties both time fields when you clear quiet hours', async () => {
  const ctx = setupTest({ quietHours: { from: '22:00', until: '07:00' } });
  const page = ctx.openNotices();

  const clear = await page.findByRole('button', { name: 'Clear' });

  await ctx.user.click(clear);
  await page.findByText('Quiet hours are off.');

  expect(page.getByLabelText('From')).toHaveValue('');
  expect(page.getByLabelText('Until')).toHaveValue('');
  expect(page.queryByRole('button', { name: 'Clear' })).toBeNull();
});

test('it keeps a newer draft when the saved schedule comes back from nixie', async () => {
  const ctx = setupTest();

  const queryClient = new QueryClient();

  const query = buildOperationQuery(ctx.stub.nixie, 'notifications.read', {});

  const page = renderWithRouter(
    <QueryClientProvider client={queryClient}>
      <NotificationsPage />
    </QueryClientProvider>,
    { nixie: ctx.stub.nixie },
  );

  const from = await page.findByLabelText('From');

  await ctx.user.type(from, '22:00');
  await ctx.user.type(page.getByLabelText('Until'), '07:00');
  await ctx.user.click(page.getByRole('button', { name: 'Save' }));
  await page.findByText('Every day from 22:00 to 07:00 the next day.');

  const draft = page.getByLabelText('From');

  await ctx.user.clear(draft);
  await ctx.user.type(draft, '21:00');

  const saved = {
    publicKey: 'orchard-key',
    isOn: false,
    quietHours: { from: '22:00', until: '07:00' },
  };

  ctx.stub.updateValue('notifications.read', saved);

  const baseline = queryClient.getQueryData(query.queryKey);

  await act(() => queryClient.invalidateQueries({ queryKey: query.queryKey }));

  expect(baseline).toStrictEqual(saved);
  expect(page.getByLabelText('From')).toHaveValue('21:00');
  expect(page.getByText('Unsaved changes')).toBeVisible();
});

test.each([
  { from: '23:58', until: '00:02', markers: ['1439', '1'] },
  { from: '09:59', until: '10:01', markers: ['600'] },
  { from: '12:00', until: '12:01', markers: ['720.5'] },
])('it marks a short interval from $from to $until even in a gap between hours', async (row) => {
  const ctx = setupTest({ quietHours: { from: row.from, until: row.until } });
  const page = ctx.openNotices();

  const form = await page.findByRole('form', { name: 'Quiet hours' });

  expect(
    Array.from(form.querySelectorAll('svg line[vector-effect="non-scaling-stroke"]'), (line) =>
      line.getAttribute('x1'),
    ),
  ).toStrictEqual([...row.markers]);
});
