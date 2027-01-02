import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TickBox } from './tick-box.tsx';

test.each([
  [false, true],
  [true, false],
])('it calls its handler with the other value when ticked is %p', async (isTicked, expected) => {
  const user = userEvent.setup();
  const handleTick = mock<(isTicked: boolean) => void>();

  const rendered = render(
    <TickBox isTicked={isTicked} label="Pick the fern" onTick={handleTick} />,
  );

  await user.click(rendered.getByRole('checkbox', { name: 'Pick the fern' }));

  expect(handleTick.mock.calls).toStrictEqual([[expected]]);
});

test('it follows a form reset when the form owns the value', async () => {
  const user = userEvent.setup();

  const page = render(
    <form>
      <label>
        <TickBox name="share" />
        Share the plan
      </label>
      <button type="reset">Clear</button>
    </form>,
  );

  const box = page.getByRole('checkbox', { name: 'Share the plan' });

  box.focus();

  await user.keyboard(' ');

  expect(box).toBeChecked();

  await user.click(page.getByRole('button', { name: 'Clear' }));

  expect(box).not.toBeChecked();
});
