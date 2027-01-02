import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Switch } from './switch.tsx';

test('it takes its name from the words beside it', async () => {
  const user = userEvent.setup();
  const handleChange = mock<(isOn: boolean) => void>();

  const page = render(
    <>
      <span id="night">Water at night</span>
      <Switch aria-labelledby="night" isOn={false} onChange={handleChange} />
    </>,
  );

  await user.click(page.getByRole('switch', { name: 'Water at night' }));

  expect(handleChange.mock.calls).toStrictEqual([[true]]);
});
