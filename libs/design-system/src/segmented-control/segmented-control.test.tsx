import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { SegmentedControl } from './segmented-control.tsx';

test.each([
  { count: 1, isDisabled: false, name: 'changes on a press while it is on' },
  { count: 0, isDisabled: true, name: 'changes nothing while it is off' },
])('it $name', async (row) => {
  const user = userEvent.setup();
  const handleChange = mock<(light: string) => void>();

  const page = render(
    <SegmentedControl
      isDisabled={row.isDisabled}
      label="Light"
      onChange={handleChange}
      options={[
        { label: 'Sun', value: 'sun' },
        { label: 'Shade', value: 'shade' },
      ]}
      value="sun"
    />,
  );

  await user.click(page.getByRole('button', { name: 'Shade' }));

  expect(handleChange).toHaveBeenCalledTimes(row.count);
});
