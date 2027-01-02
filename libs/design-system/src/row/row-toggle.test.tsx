import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { RowToggle } from './row-toggle.tsx';

test('it says that it is closed and asks to open on a press', async () => {
  const handleToggle = mock<(isOpen: boolean) => void>(() => {});

  const rendered = render(
    <RowToggle isOpen={false} onToggle={handleToggle}>
      Shed
    </RowToggle>,
  );

  await userEvent.click(rendered.getByRole('button', { name: 'Shed', expanded: false }));

  expect(handleToggle.mock.calls).toStrictEqual([[true]]);
});

test('it says that it is open and asks to close on a press', async () => {
  const handleToggle = mock<(isOpen: boolean) => void>(() => {});

  const rendered = render(
    <RowToggle isOpen onToggle={handleToggle}>
      Shed
    </RowToggle>,
  );

  await userEvent.click(rendered.getByRole('button', { name: 'Shed', expanded: true }));

  expect(handleToggle.mock.calls).toStrictEqual([[false]]);
});
