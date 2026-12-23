import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { waitFor } from '@zgeoff/testing';
import { ApprovalBar } from './approval-bar.tsx';

function setupTest() {
  const handlers = {
    onAlwaysAllow: mock(() => {}),
    onApprove: mock(() => {}),
    onDecline: mock(() => {}),
    onDefer: mock(() => {}),
    onEdit: mock(() => {}),
  };

  const rendered = render(
    <ApprovalBar
      job="For the garden job"
      onAlwaysAllow={handlers.onAlwaysAllow}
      onApprove={handlers.onApprove}
      onDecline={handlers.onDecline}
      onDefer={handlers.onDefer}
      onEdit={handlers.onEdit}
      reason="It books a slot in your name."
      title="Book the tip run"
    />,
  );

  return { handlers, rendered, user: userEvent.setup() };
}

test('it shows the reason and the other answers after More', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'More' }));

  expect([
    ctx.rendered.queryByText('It books a slot in your name.') !== null,
    ctx.rendered.queryByRole('button', { name: 'Decline' }) !== null,
  ]).toStrictEqual([true, true]);
});

test('it hides the reason and the other answers after Less', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'More' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Less' }));

  // the closing content leaves the page a frame or more after the click
  await waitFor(() => {
    expect(ctx.rendered.queryByRole('button', { name: 'Decline' })).toBeNull();
  });
});

test('it closes on Escape, and focuses More', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'More' }));
  await ctx.user.tab();
  await ctx.user.keyboard('{Escape}');

  await waitFor(() => {
    expect([
      ctx.rendered.queryByRole('button', { name: 'Decline' }),
      document.activeElement,
    ]).toStrictEqual([null, ctx.rendered.getByRole('button', { name: 'More' })]);
  });
});

test.each([
  { handler: 'onApprove', name: 'Approve' },
  { handler: 'onAlwaysAllow', name: 'Always allow' },
  { handler: 'onEdit', name: 'Edit' },
  { handler: 'onDefer', name: 'Defer' },
  { handler: 'onDecline', name: 'Decline' },
] as const)('it calls its own handler for $name', async (row) => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'More' }));
  await ctx.user.click(ctx.rendered.getByRole('button', { name: row.name }));

  expect(
    Object.entries(ctx.handlers)
      .filter(([, handler]) => handler.mock.calls.length > 0)
      .map(([name]) => name),
  ).toStrictEqual([row.handler]);
});

test("it also calls the caller's own key handler", async () => {
  const user = userEvent.setup();
  const handleKeyDown = mock(() => {});

  const rendered = render(
    <ApprovalBar
      job="For the garden job"
      onAlwaysAllow={mock(() => {})}
      onApprove={mock(() => {})}
      onDecline={mock(() => {})}
      onDefer={mock(() => {})}
      onEdit={mock(() => {})}
      onKeyDown={handleKeyDown}
      reason="It books a slot in your name."
      title="Book the tip run"
    />,
  );

  rendered.getByRole('button', { name: 'Approve' }).focus();

  await user.keyboard('{Escape}');

  expect(handleKeyDown).toHaveBeenCalledTimes(1);
});

test('it takes the answers out of the tab order at once on Escape, before they finish closing', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'More' }));

  const answer = ctx.rendered.getByRole('button', { name: 'Always allow' });

  await ctx.user.keyboard('{Escape}');

  // user-event's Tab ignores inert, which a browser obeys, so check what the browser reads
  expect(answer.closest('[inert]')).not.toBeNull();
});

test('it moves from More into the answers it reveals on Tab', async () => {
  const ctx = setupTest();

  ctx.rendered.getByRole('button', { name: 'More' }).focus();

  await ctx.user.keyboard('{Enter}');
  await ctx.user.tab();

  expect(document.activeElement).toBe(ctx.rendered.getByRole('button', { name: 'Always allow' }));
});
