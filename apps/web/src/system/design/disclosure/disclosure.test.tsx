import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Disclosure } from './disclosure.tsx';

test('it keeps an unfinished edit when you close and reopen a section', async () => {
  const user = userEvent.setup();

  const view = render(
    <Disclosure label="Tools" detail="2">
      <input aria-label="Name" />
    </Disclosure>,
  );

  const title = view.getByText('Tools');

  await user.click(title);

  const field = view.getByRole('textbox', { name: 'Name' });

  await user.type(field, 'Trowel');
  await user.click(title);

  expect(title.closest('details')).not.toHaveAttribute('open');

  await user.click(title);

  expect(view.getByRole('textbox', { name: 'Name' })).toHaveValue('Trowel');
});
