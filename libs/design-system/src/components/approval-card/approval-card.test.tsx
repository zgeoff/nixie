import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { createRef } from 'react';
import { ApprovalCard } from './approval-card.tsx';

test.each([
  { handler: 'onApprove', name: 'Approve' },
  { handler: 'onAlwaysAllow', name: 'Always allow' },
  { handler: 'onEdit', name: 'Edit' },
  { handler: 'onDefer', name: 'Defer' },
  { handler: 'onDecline', name: 'Decline' },
] as const)('it calls its own handler for $name', async (row) => {
  const user = userEvent.setup();

  const handlers = {
    onAlwaysAllow: mock(() => {}),
    onApprove: mock(() => {}),
    onDecline: mock(() => {}),
    onDefer: mock(() => {}),
    onEdit: mock(() => {}),
  };

  const rendered = render(
    <ApprovalCard
      onAlwaysAllow={handlers.onAlwaysAllow}
      onApprove={handlers.onApprove}
      onDecline={handlers.onDecline}
      onDefer={handlers.onDefer}
      onEdit={handlers.onEdit}
      reason="It books a slot in your name."
      title="Book the tip run"
    />,
  );

  await user.click(rendered.getByRole('button', { name: row.name }));

  expect(
    Object.entries(handlers)
      .filter(([, handler]) => handler.mock.calls.length > 0)
      .map(([name]) => name),
  ).toStrictEqual([row.handler]);
});

test('it hands its article to the ref the caller passes', () => {
  const ref = createRef<HTMLElement>();

  const rendered = render(
    <ApprovalCard
      onAlwaysAllow={mock(() => {})}
      onApprove={mock(() => {})}
      onDecline={mock(() => {})}
      onDefer={mock(() => {})}
      onEdit={mock(() => {})}
      reason="It books a slot in your name."
      ref={ref}
      title="Book the tip run"
    />,
  );

  expect(ref.current).toBe(rendered.getByRole('article'));
});
