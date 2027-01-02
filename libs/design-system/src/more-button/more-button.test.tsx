import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MoreButton } from './more-button.tsx';

test('it keeps the focus and refuses a second press when a press turns it off', async () => {
  const user = userEvent.setup();
  const handleClick = mock(() => {});
  const page = render(<MoreButton aria-label="Bed actions" onClick={handleClick} />);
  const button = page.getByRole('button', { name: 'Bed actions' });

  await user.click(button);

  page.rerender(<MoreButton aria-label="Bed actions" disabled onClick={handleClick} />);

  await user.keyboard('{Enter}');

  expect(button).toHaveFocus();
  expect(button).toHaveAttribute('aria-disabled', 'true');
  expect(handleClick).toHaveBeenCalledTimes(1);
});
