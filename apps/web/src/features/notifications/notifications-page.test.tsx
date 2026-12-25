import { expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { renderWithRouter } from '../../system/test-utils/render-with-router.tsx';
import { NotificationsPage } from './notifications-page.tsx';
import { createStubPush } from './test-utils/create-stub-push.ts';
import type { NotificationsRead } from './types.ts';

function setupTest(read: Partial<NotificationsRead> = {}) {
  const notifications: NotificationsRead = {
    publicKey: 'orchard-key',
    isOn: false,
    quietHours: null,
    ...read,
  };

  const stub = buildStubNixie({
    'notifications.read': notifications,
    'notifications.turn-on': null,
    'notifications.change-settings': null,
  });

  const stubPush = createStubPush();

  return {
    ...stubPush,
    stub,
    user: userEvent.setup(),
    open: () => renderWithRouter(<NotificationsPage push={stubPush.push} />, { nixie: stub.nixie }),
    readPresses: () =>
      stub.calls
        .filter((call) => call.clientActionID !== undefined)
        .map((call) => ({ operation: call.operation, input: call.input })),
  };
}

test('it registers the browser with nixie when you turn notices on', async () => {
  const ctx = setupTest();
  const page = ctx.open();

  const turnOn = await page.findByRole('button', { name: 'Turn on notices' });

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

test('it offers to turn on again when nixie did not take the registration that the browser holds', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  ctx.stub.updateResult('notifications.turn-on', {
    kind: 'refused',
    actionID: 'action-refused',
    refusal: { code: 'no-session' },
    sentence: 'Only a browser that is signed in can turn notifications on.',
  });

  const page = ctx.open();

  const turnOn = await page.findByRole('button', { name: 'Turn on notices' });

  expect([turnOn, page.queryByText('Notices are on for this browser.')]).toStrictEqual([
    turnOn,
    null,
  ]);
});

test('it drops a registration made with another key, and offers to turn on', async () => {
  const ctx = setupTest();

  await ctx.push.register('meadow-key');

  const page = ctx.open();

  await page.findByRole('button', { name: 'Turn on notices' });

  expect([ctx.browser.held, ctx.readPresses()]).toStrictEqual([{ kind: 'off' }, []]);
});

test.each([
  {
    name: 'a browser with no web push',
    held: { kind: 'unsupported' } as const,
    text: 'This browser cannot receive notices. Install nixie as an app, or use another one.',
  },
  {
    name: 'a browser that blocks nixie',
    held: { kind: 'blocked' } as const,
    text: 'This browser blocks notices from nixie. Allow them in its site settings.',
  },
])('it says what to do in $name, and offers no button', async (row) => {
  const ctx = setupTest();

  ctx.browser.held = row.held;

  const page = ctx.open();

  await page.findByText(row.text);

  expect(page.queryByRole('button', { name: /^Turn/u })).toBeNull();
});

test('it says so when the browser fails to say whether notices are on', async () => {
  const ctx = setupTest();

  ctx.reading.failure = new Error('the shed tablet has no storage left');

  const page = ctx.open();

  const alert = await page.findByRole('alert');

  expect(alert.textContent).toBe(
    'This browser did not say whether notices are on. Load the page again.',
  );
});

test('it says that the browser blocks notices once you refuse its prompt', async () => {
  const ctx = setupTest();

  ctx.permission.answer = 'denied';

  const page = ctx.open();

  const turnOn = await page.findByRole('button', { name: 'Turn on notices' });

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

  const turnOn = await page.findByRole('button', { name: 'Turn on notices' });

  await ctx.user.click(turnOn);

  const alert = await page.findByRole('alert');

  expect([
    alert.textContent,
    page.queryByRole('button', { name: 'Turn on notices' }),
  ]).toStrictEqual(['Notices did not turn on. Try again.', turnOn]);
});

test('it saves your quiet hours, and clears them', async () => {
  const ctx = setupTest({ quietHours: { from: '22:00', until: '07:00' } });
  const page = ctx.open();

  const element = await page.findByRole('form', { name: 'Quiet hours' });

  const form = within(element);

  await ctx.user.clear(form.getByLabelText('From'));
  await ctx.user.type(form.getByLabelText('From'), '21:30');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  const clear = await form.findByRole('button', { name: 'Clear' });

  await ctx.user.click(clear);

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'notifications.change-settings',
      input: { quietHours: { from: '21:30', until: '07:00' } },
    },
    { operation: 'notifications.change-settings', input: { quietHours: null } },
  ]);
});

test('it offers only your quiet hours once notices are on', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  const page = ctx.open();

  await page.findByText('Notices are on for this browser.');

  expect(page.getAllByRole('button').map((button) => button.textContent)).toStrictEqual(['Save']);
});
