import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { TextField } from '../text-field/text-field.tsx';
import { FormDialog } from './form-dialog.tsx';

function setupTest() {
  const handleClose = mock(() => {});
  const handleSubmit = mock(() => {});

  return {
    handleClose,
    handleSubmit,
    user: userEvent.setup(),
    renderForm: (props: Partial<ComponentProps<typeof FormDialog>> = {}) =>
      render(
        <FormDialog
          heading="Add a bed"
          isPending={false}
          onClose={handleClose}
          onSubmit={handleSubmit}
          submitLabel="Add"
          {...props}
        >
          <TextField label="Name" />
          <TextField label="Soil" />
        </FormDialog>,
      ),
  };
}

test('it submits on Enter in a field', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm();

  await ctx.user.type(page.getByRole('textbox', { name: 'Name' }), 'Herbs{Enter}');

  expect(ctx.handleSubmit).toHaveBeenCalledTimes(1);
});

test('it gives its cancel button the focus when its caller asks for that', () => {
  const ctx = setupTest();
  const page = ctx.renderForm({ startsAtCancel: true });

  expect(page.getByRole('button', { name: 'Cancel' })).toHaveFocus();
});

test('it closes on a press outside while nothing is typed', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm();

  await ctx.user.click(page.getByRole('dialog', { name: 'Add a bed' }));

  expect(ctx.handleClose).toHaveBeenCalledTimes(1);
});

test('it stays open on a press outside once something is typed', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm();

  await ctx.user.type(page.getByRole('textbox', { name: 'Name' }), 'Herbs');
  await ctx.user.click(page.getByRole('dialog', { name: 'Add a bed' }));

  expect(ctx.handleClose).not.toHaveBeenCalled();
});

test('it stays open on a press outside when its caller holds a change', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm({ hasChanges: true });

  await ctx.user.click(page.getByRole('dialog', { name: 'Add a bed' }));

  expect(ctx.handleClose).not.toHaveBeenCalled();
});

test('it closes on Escape with something typed', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm();

  await ctx.user.type(page.getByRole('textbox', { name: 'Name' }), 'Herbs{Escape}');

  expect(ctx.handleClose).toHaveBeenCalledTimes(1);
});

test('it closes on Cancel with something typed', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm();

  await ctx.user.type(page.getByRole('textbox', { name: 'Name' }), 'Herbs');
  await ctx.user.click(page.getByRole('button', { name: 'Cancel' }));

  expect(ctx.handleClose).toHaveBeenCalledTimes(1);
});

test('it neither closes nor submits again while it is pending', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm({ isPending: true });

  await ctx.user.type(page.getByRole('textbox', { name: 'Name' }), '{Enter}{Escape}');
  await ctx.user.click(page.getByRole('button', { name: 'Cancel' }));
  await ctx.user.click(page.getByRole('dialog', { name: 'Add a bed' }));

  expect([ctx.handleClose.mock.calls, ctx.handleSubmit.mock.calls]).toStrictEqual([[], []]);
});

test('it submits nothing until it can', async () => {
  const ctx = setupTest();
  const page = ctx.renderForm({ canSubmit: false });

  await ctx.user.type(page.getByRole('textbox', { name: 'Name' }), 'Herbs{Enter}');

  expect(page.getByRole('button', { name: 'Add' })).toBeDisabled();
  expect(ctx.handleSubmit).not.toHaveBeenCalled();
});
