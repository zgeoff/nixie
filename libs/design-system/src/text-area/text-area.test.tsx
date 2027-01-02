import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TextArea } from './text-area.tsx';

test('it links its label, hint and error to the box', async () => {
  const user = userEvent.setup();

  const page = render(
    <TextArea error="Write one plant on each line." hint="Shown beside the bed." label="Plants" />,
  );

  await user.click(page.getByText('Plants'));
  await user.keyboard('Basil');

  const box = page.getByRole('textbox', { name: 'Plants' });

  expect(box).toHaveValue('Basil');
  expect(box).toHaveAccessibleDescription('Shown beside the bed. Write one plant on each line.');
  expect(box).toHaveAttribute('aria-invalid', 'true');
});
