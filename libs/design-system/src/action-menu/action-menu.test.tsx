import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ActionMenu } from './action-menu.tsx';

test('it keeps the focus on an item that turns off while the menu is open, and refuses its press', async () => {
  const user = userEvent.setup();
  const handleSelect = mock(() => {});

  const page = render(
    <ActionMenu items={[{ label: 'Water', onSelect: handleSelect }]} label="Bed actions" />,
  );

  await user.click(page.getByRole('button', { name: 'Bed actions' }));

  const item = page.getByRole('menuitem', { name: 'Water' });

  page.rerender(
    <ActionMenu
      items={[{ label: 'Water', onSelect: handleSelect, disabled: true }]}
      label="Bed actions"
    />,
  );

  await user.keyboard('{Enter}');

  expect(item).toHaveFocus();
  expect(item).toHaveAttribute('aria-disabled', 'true');
  expect(handleSelect).not.toHaveBeenCalled();
});
