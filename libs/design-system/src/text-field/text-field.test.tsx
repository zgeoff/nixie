import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TextField } from './text-field.tsx';

test('it names a field with a hidden label, and describes it with its unit', () => {
  const page = render(
    <TextField defaultValue="20" label="Water for" labelPlacement="hidden" suffix="minutes" />,
  );

  expect(page.getByRole('textbox', { name: 'Water for' })).toHaveAccessibleDescription('minutes');
});

test('it keeps the label, guidance and validation separate as you type', async () => {
  const user = userEvent.setup();

  const page = render(
    <>
      <p id="source">From your calendar.</p>
      <TextField
        label="Event"
        placeholder="Plant swap"
        aria-describedby="source"
        hint="Use the full title."
        error="Choose another title."
      />
      <TextField label="Room" hint="Optional" />
    </>,
  );

  const input = page.getByRole('textbox', { name: 'Event' });

  await user.click(page.getByText('Event'));
  await user.keyboard('Repotting day');

  expect(input).toHaveValue('Repotting day');

  expect(input).toHaveAccessibleDescription(
    'From your calendar. Use the full title. Choose another title.',
  );

  expect(input).toHaveAttribute('aria-invalid', 'true');
  expect(page.getByRole('textbox', { name: 'Room' })).toHaveAccessibleDescription('Optional');
});
