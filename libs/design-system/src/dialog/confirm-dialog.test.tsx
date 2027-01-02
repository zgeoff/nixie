import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { ConfirmDialog } from './confirm-dialog.tsx';

function setupTest() {
  const handleCancel = mock(() => {});
  const handleConfirm = mock(() => {});

  return {
    handleCancel,
    handleConfirm,
    user: userEvent.setup(),
    renderQuestion: (props: Partial<ComponentProps<typeof ConfirmDialog>> = {}) =>
      render(
        <ConfirmDialog
          cancelLabel="Keep it"
          confirmLabel="Remove"
          heading="Remove Herb spiral?"
          isPending={false}
          onCancel={handleCancel}
          onConfirm={handleConfirm}
          {...props}
        >
          Its plants leave the watering plan.
        </ConfirmDialog>,
      ),
  };
}

test('it says what happens, and Enter on opening gives the safe answer', async () => {
  const ctx = setupTest();
  const page = ctx.renderQuestion();

  await ctx.user.keyboard('{Enter}');

  expect(page.getByRole('dialog', { name: 'Remove Herb spiral?' })).toHaveAccessibleDescription(
    'Its plants leave the watering plan.',
  );

  expect([ctx.handleCancel.mock.calls.length, ctx.handleConfirm.mock.calls.length]).toStrictEqual([
    1, 0,
  ]);
});

test('it confirms on a press', async () => {
  const ctx = setupTest();
  const page = ctx.renderQuestion();

  await ctx.user.click(page.getByRole('button', { name: 'Remove' }));

  expect(ctx.handleConfirm).toHaveBeenCalledTimes(1);
});

test('it takes no answer while it is pending', async () => {
  const ctx = setupTest();
  const page = ctx.renderQuestion({ isPending: true });

  await ctx.user.click(page.getByRole('button', { name: 'Remove' }));
  await ctx.user.click(page.getByRole('button', { name: 'Keep it' }));
  await ctx.user.click(page.getByRole('dialog', { name: 'Remove Herb spiral?' }));
  await ctx.user.keyboard('{Escape}');

  expect([ctx.handleCancel.mock.calls, ctx.handleConfirm.mock.calls]).toStrictEqual([[], []]);
});

test('it can still be left when only the confirm button is off', async () => {
  const ctx = setupTest();
  const page = ctx.renderQuestion({ isDisabled: true });

  await ctx.user.click(page.getByRole('button', { name: 'Remove' }));
  await ctx.user.click(page.getByRole('button', { name: 'Keep it' }));

  expect([ctx.handleCancel.mock.calls.length, ctx.handleConfirm.mock.calls.length]).toStrictEqual([
    1, 0,
  ]);
});
