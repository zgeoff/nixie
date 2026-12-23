import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ConfirmButtons } from './confirm-buttons.tsx';

function setupTest() {
  const handlers = {
    onCancel: mock(() => {}),
    onConfirm: mock(() => {}),
    onOuterKeyDown: mock(() => {}),
  };

  const rendered = render(
    <div onKeyDown={handlers.onOuterKeyDown}>
      <ConfirmButtons
        cancelLabel="Leave it"
        confirmLabel="Dig it up"
        onCancel={handlers.onCancel}
        onConfirm={handlers.onConfirm}
        question="Dig up the fern?"
      />
    </div>,
  );

  return { handlers, rendered, user: userEvent.setup() };
}

test('it puts the focus on the safe answer', () => {
  const ctx = setupTest();

  expect(document.activeElement).toBe(ctx.rendered.getByRole('button', { name: 'Leave it' }));
});

test('it cancels on Escape without passing the key on', async () => {
  const ctx = setupTest();

  await ctx.user.keyboard('{Escape}');

  expect([
    ctx.handlers.onCancel.mock.calls.length,
    ctx.handlers.onOuterKeyDown.mock.calls.length,
  ]).toStrictEqual([1, 0]);
});

test('it confirms only from its own button', async () => {
  const ctx = setupTest();

  await ctx.user.click(ctx.rendered.getByRole('button', { name: 'Dig it up' }));

  expect([
    ctx.handlers.onConfirm.mock.calls.length,
    ctx.handlers.onCancel.mock.calls.length,
  ]).toStrictEqual([1, 0]);
});
