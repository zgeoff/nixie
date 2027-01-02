import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Radio } from './radio.tsx';

test('it picks the choice on a press on its words', async () => {
  const user = userEvent.setup();
  const handlePick = mock(() => {});
  const page = render(<Radio isPicked={false} label="North bed" name="bed" onPick={handlePick} />);

  await user.click(page.getByText('North bed'));

  expect(handlePick).toHaveBeenCalledTimes(1);
});

test('it is a radio named by its words, and shows which choice is picked', () => {
  const page = render(
    <>
      <Radio isPicked label="North bed" name="bed" onPick={() => {}} />
      <Radio isPicked={false} label="South bed" name="bed" onPick={() => {}} />
    </>,
  );

  expect(page.getByRole('radio', { name: 'North bed' })).toBeChecked();
  expect(page.getByRole('radio', { name: 'South bed' })).not.toBeChecked();
});

test('it picks nothing while it is off', async () => {
  const user = userEvent.setup();
  const handlePick = mock(() => {});

  const page = render(
    <Radio isDisabled isPicked={false} label="North bed" name="bed" onPick={handlePick} />,
  );

  await user.click(page.getByText('North bed'));

  expect(handlePick).not.toHaveBeenCalled();
});
