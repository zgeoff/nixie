import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TickRow } from './tick-row.tsx';

test.each(['Fed', 'Half a can for each plant.'])(
  'it ticks the box on a press on the words %p',
  async (words) => {
    const user = userEvent.setup();
    const handleTick = mock<(isTicked: boolean) => void>();

    const page = render(
      <TickRow
        detail="Half a can for each plant."
        isTicked={false}
        label="Fed"
        onTick={handleTick}
      />,
    );

    await user.click(page.getByText(words));

    expect(handleTick.mock.calls).toStrictEqual([[true]]);
  },
);

test('it names its box by the label, and describes it by the detail', () => {
  const page = render(
    <TickRow detail="Half a can for each plant." isTicked label="Fed" onTick={() => {}} />,
  );

  expect(page.getByRole('checkbox', { name: 'Fed' })).toHaveAccessibleDescription(
    'Half a can for each plant.',
  );
});

test('it ticks nothing while it is off', async () => {
  const user = userEvent.setup();
  const handleTick = mock<(isTicked: boolean) => void>();
  const page = render(<TickRow isDisabled isTicked={false} label="Fed" onTick={handleTick} />);

  await user.click(page.getByText('Fed'));

  expect(handleTick).not.toHaveBeenCalled();
});
