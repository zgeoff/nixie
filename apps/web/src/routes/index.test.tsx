import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createDeviceSession } from '../test-utils/create-device-session';
import { store } from '../test-utils/mocks/store';
import { renderRoute } from '../test-utils/render-route';

test('it scrolls the conversation to the message that its link names, behind 120 later records', async () => {
  const scrolls = spyOn(HTMLElement.prototype, 'scrollIntoView');

  onTestFinished(() => {
    scrolls.mockRestore();
  });

  await createDeviceSession();

  await store.records.create({
    kind: 'task_message',
    taskMessage: {
      from: 'k3vq8m2xpa',
      fromName: 'Garden plan',
      messageID: 'm7q2x9k4pa',
      text: 'Which bed gets the beans?',
      to: 'conversation',
    },
    thread: 'conversation',
  });

  await Promise.all(
    Array.from({ length: 120 }, () =>
      store.records.create({ kind: 'task.step_started', thread: 'conversation' }),
    ),
  );

  const rendered = renderRoute('/#task-message-m7q2x9k4pa');

  const message = await rendered.findByRole(
    'listitem',
    { name: 'Message from Garden plan' },
    { timeout: 4000 },
  );

  await waitFor(() => {
    expect(scrolls.mock.contexts).toContain(message);
  });
});

test('it renders the conversation around a record of a kind the page does not know, without throwing', async () => {
  await createDeviceSession();

  await store.records.create({ kind: 'owner_message', message: { text: 'Is the kettle on?' } });
  await store.records.create({ kind: 'harbour.unknown_kind' });
  await store.records.create({ kind: 'model.reply', message: { text: 'It is on.' } });

  const rendered = renderRoute('/');

  const asked = await rendered.findByText('Is the kettle on?', {}, { timeout: 4000 });
  const answered = await rendered.findByText('It is on.');

  expect(asked).toBeTruthy();
  expect(answered).toBeTruthy();
});

function setupTest() {
  onTestFinished(() => {
    globalThis.sessionStorage.clear();
  });

  return {
    askForApproval: async (overrides: Parameters<typeof store.approvalRows.create>[0]) => {
      const row = await store.approvalRows.create(overrides);

      await store.records.create({
        kind: 'policy.action_proposed',
        proposal: { proposalID: row.proposalID, shortID: row.shortID },
      });

      return row;
    },
    findRow: (proposalID: string) =>
      store.approvalRows.findFirst((query) => query.where({ proposalID })),
  };
}

test('it shows a proposal card as a toast beside the conversation, and not in the message list', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  await store.records.create({ kind: 'owner_message', message: { text: 'Send the tide table.' } });
  await ctx.askForApproval({ sentence: 'Send the tide table to the harbour office.' });

  const rendered = renderRoute('/');

  const toast = await rendered.findByRole('complementary', { name: 'Approval' }, { timeout: 4000 });
  const list = await rendered.findByRole('list', { name: 'Conversation' });

  expect(within(toast).getByRole('region', { name: 'Routine proposal' })).toBeTruthy();
  expect(within(list).queryByRole('region', { name: 'Routine proposal' })).toBeNull();

  expect(within(toast).getByRole('link', { name: 'Approvals' })).toHaveAttribute(
    'href',
    '/proposals',
  );
});

test('it answers a proposal from its toast', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  await createDeviceSession();

  const row = await ctx.askForApproval({ approveLabel: 'Send the tide table' });

  const rendered = renderRoute('/');

  const toast = await rendered.findByRole('complementary', { name: 'Approval' }, { timeout: 4000 });
  const approve = await within(toast).findByRole('button', { name: 'Send the tide table' });

  await user.click(approve);

  await waitFor(() => {
    expect(ctx.findRow(row.proposalID)?.state).toBe('approved');
  });
});

test('it hides a dismissed toast and leaves its proposal open', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  await createDeviceSession();

  const row = await ctx.askForApproval({});

  const rendered = renderRoute('/');

  const toast = await rendered.findByRole('complementary', { name: 'Approval' }, { timeout: 4000 });

  await user.click(within(toast).getByRole('button', { name: 'Dismiss' }));

  await waitFor(() => {
    expect(rendered.queryByRole('complementary', { name: 'Approval' })).toBeNull();
  });

  expect(ctx.findRow(row.proposalID)?.state).toBe('pending');
});

test('it dismisses a toast of a card that needs a passkey', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  await createDeviceSession();

  const row = await ctx.askForApproval({ riskClass: 'always_ask', sentence: 'Pay the berth fee.' });

  const rendered = renderRoute('/');

  const toast = await rendered.findByRole('complementary', { name: 'Approval' }, { timeout: 4000 });

  await user.click(within(toast).getByRole('button', { name: 'Dismiss' }));

  await waitFor(() => {
    expect(rendered.queryByRole('complementary', { name: 'Approval' })).toBeNull();
  });

  expect(ctx.findRow(row.proposalID)?.state).toBe('pending');
});

test('it shows an open proposal, not the answered one, when the newest is answered while two older ones wait', async () => {
  const ctx = setupTest();
  const user = userEvent.setup();

  await createDeviceSession();

  await ctx.askForApproval({ sentence: 'Send the first note.' });
  await ctx.askForApproval({ sentence: 'Send the second note.' });

  const third = await ctx.askForApproval({
    approveLabel: 'Send the third note',
    sentence: 'Send the third.',
  });

  const rendered = renderRoute('/');

  const toast = await rendered.findByRole('complementary', { name: 'Approval' }, { timeout: 4000 });
  const answer = await within(toast).findByRole('button', { name: 'Send the third note' });

  await user.click(answer);

  await waitFor(() => {
    expect(ctx.findRow(third.proposalID)?.state).toBe('approved');
  });

  const second = await within(toast).findByText('Send the second note.');

  expect(second).toBeVisible();
  expect(within(toast).getByRole('link', { name: 'Approvals (2 more)' })).toBeTruthy();
});

test('it shows no toast for a dismissal that sessionStorage holds in a form it cannot read', async () => {
  const ctx = setupTest();

  await createDeviceSession();

  globalThis.sessionStorage.setItem('nixie.dismissedApprovalToasts', '{');

  await ctx.askForApproval({ sentence: 'Send the tide table to the harbour office.' });

  const rendered = renderRoute('/');

  const toast = await rendered.findByRole('complementary', { name: 'Approval' }, { timeout: 4000 });

  expect(toast).toBeTruthy();
});
