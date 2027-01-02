import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Select } from './select.tsx';

test('it links its label, hint and error to the list', () => {
  const page = render(
    <Select error="Choose a soil that drains." hint="The bag says which." label="Soil">
      <option>Clay</option>
    </Select>,
  );

  const list = page.getByRole('combobox', { name: 'Soil' });

  expect(list).toHaveAccessibleDescription('The bag says which. Choose a soil that drains.');
  expect(list).toHaveAttribute('aria-invalid', 'true');
});

test('it shows a saved value that is no longer offered, and no one can choose it again', () => {
  const page = render(
    <Select
      label="Soil"
      missingOption={{ label: 'Peat, no longer offered', value: 'peat' }}
      onChange={() => {}}
      value="peat"
    >
      <option value="clay">Clay</option>
    </Select>,
  );

  expect(page.getByRole('combobox', { name: 'Soil' })).toHaveDisplayValue(
    'Peat, no longer offered',
  );

  expect(page.getByRole('option', { name: 'Peat, no longer offered' })).toBeDisabled();
});

test('it tells its caller what was chosen', async () => {
  const user = userEvent.setup();
  const handleChoice = mock<(soil: string) => void>();

  const page = render(
    <Select
      label="Soil"
      onChange={(event) => {
        handleChoice(event.target.value);
      }}
      value="clay"
    >
      <option value="clay">Clay</option>
      <option value="loam">Loam</option>
    </Select>,
  );

  await user.selectOptions(page.getByRole('combobox', { name: 'Soil' }), 'Loam');

  expect(handleChoice.mock.calls).toStrictEqual([['loam']]);
});
