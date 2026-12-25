import { expect, test } from 'bun:test';
import { ORPCError } from '@orpc/client';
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
    settings: { quietHours: null, batchSeconds: 30, presenceSeconds: 120 },
    waiting: [
      { label: 'Approvals', page: '/approvals', count: 2 },
      { label: 'Models', page: '/models', count: 1 },
    ],
    ...read,
  };

  const stub = buildStubNixie({
    'notifications.read': notifications,
    'notifications.turn-on': null,
    'notifications.turn-off': null,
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

test('it registers the browser with nixie when you turn notifications on', async () => {
  const ctx = setupTest();
  const page = ctx.open();

  const turnOn = await page.findByRole('button', { name: 'Turn on' });

  await ctx.user.click(turnOn);
  await page.findByText('Notifications are on for this browser.');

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

  await page.findByText('Notifications are on for this browser.');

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

  const turnOn = await page.findByRole('button', { name: 'Turn on' });

  expect([turnOn, page.queryByText('Notifications are on for this browser.')]).toStrictEqual([
    turnOn,
    null,
  ]);
});

test('it drops a registration made with another key, and offers to turn on', async () => {
  const ctx = setupTest();

  await ctx.push.register('meadow-key');

  const page = ctx.open();

  await page.findByRole('button', { name: 'Turn on' });

  expect([ctx.browser.held, ctx.readPresses()]).toStrictEqual([{ kind: 'off' }, []]);
});

test.each([
  {
    name: 'a browser with no web push',
    held: { kind: 'unsupported' } as const,
    text: "This browser can't receive notifications. Install nixie as an app, or use another one.",
  },
  {
    name: 'a browser that blocks nixie',
    held: { kind: 'blocked' } as const,
    text: 'This browser blocks notifications from nixie. Allow them in its site settings.',
  },
])('it says what to do in $name, and offers no button', async (row) => {
  const ctx = setupTest();

  ctx.browser.held = row.held;

  const page = ctx.open();

  await page.findByText(row.text);

  expect(page.queryByRole('button', { name: /^Turn/u })).toBeNull();
});

test('it says so when the browser fails to say whether notifications are on', async () => {
  const ctx = setupTest();

  ctx.reading.failure = new Error('the shed tablet has no storage left');

  const page = ctx.open();

  const alert = await page.findByRole('alert');

  expect(alert.textContent).toBe(
    'This browser did not say whether notifications are on. Load the page again.',
  );
});

test('it says that the browser blocks notifications once you refuse its prompt', async () => {
  const ctx = setupTest();

  ctx.permission.answer = 'denied';

  const page = ctx.open();

  const turnOn = await page.findByRole('button', { name: 'Turn on' });

  await ctx.user.click(turnOn);

  const shown = await page.findByText(
    'This browser blocks notifications from nixie. Allow them in its site settings.',
  );

  expect([shown.tagName, ctx.readPresses()]).toStrictEqual(['P', []]);
});

test("it says that notifications did not turn on when the browser's push service fails", async () => {
  const ctx = setupTest();

  ctx.service.failure = new DOMException('Registration failed', 'AbortError');

  const page = ctx.open();

  const turnOn = await page.findByRole('button', { name: 'Turn on' });

  await ctx.user.click(turnOn);

  const alert = await page.findByRole('alert');

  expect([alert.textContent, page.queryByRole('button', { name: 'Turn on' })]).toStrictEqual([
    'Notifications did not turn on. Try again.',
    turnOn,
  ]);
});

test("it ends the browser's own registration, then nixie's, when you turn notifications off", async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  const page = ctx.open();

  const turnOff = await page.findByRole('button', { name: 'Turn off' });

  await ctx.user.click(turnOff);
  await page.findByRole('button', { name: 'Turn on' });

  expect([ctx.browser.held, ctx.readPresses().at(-1)]).toStrictEqual([
    { kind: 'off' },
    { operation: 'notifications.turn-off', input: {} },
  ]);
});

test('it says that nixie was not told when the browser is off and the call failed', async () => {
  const ctx = setupTest();

  await ctx.push.register('orchard-key');

  const gate = ctx.stub.hold('notifications.turn-off');
  const page = ctx.open();

  const turnOff = await page.findByRole('button', { name: 'Turn off' });

  await ctx.user.click(turnOff);

  gate.reject(new ORPCError('FORBIDDEN'));

  const alert = await page.findByRole('alert');

  expect([alert.textContent, ctx.browser.held]).toStrictEqual([
    'nixie does not know that this browser is off. This screen may not do that, so nothing changed.',
    { kind: 'off' },
  ]);
});

test('it saves your quiet hours, and clears them', async () => {
  const ctx = setupTest({
    settings: {
      quietHours: { from: '22:00', until: '07:00' },
      batchSeconds: 30,
      presenceSeconds: 120,
    },
  });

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

test('it saves the two waits in seconds', async () => {
  const ctx = setupTest();
  const page = ctx.open();

  const element = await page.findByRole('form', { name: 'Waits' });

  const form = within(element);

  await ctx.user.clear(form.getByLabelText('Seconds to wait for more'));
  await ctx.user.type(form.getByLabelText('Seconds to wait for more'), '45');
  await ctx.user.click(form.getByRole('button', { name: 'Save' }));

  expect(ctx.readPresses()).toStrictEqual([
    {
      operation: 'notifications.change-settings',
      input: { batchSeconds: 45, presenceSeconds: 120 },
    },
  ]);
});

test('it links how many things wait to the page of each', async () => {
  const ctx = setupTest();
  const page = ctx.open();

  await page.findByRole('link', { name: 'Approvals: 2' });

  expect(
    page.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]),
  ).toStrictEqual([
    ['Approvals: 2', '/approvals'],
    ['Models: 1', '/models'],
  ]);
});

test('it says that nothing waits when no page has anything for you', async () => {
  const ctx = setupTest({ waiting: [] });
  const page = ctx.open();

  const text = await page.findByText('Nothing waits for you now.');

  expect([text.tagName, page.queryByRole('list')]).toStrictEqual(['P', null]);
});
