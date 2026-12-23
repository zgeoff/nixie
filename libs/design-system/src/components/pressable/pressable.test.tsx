import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { Pressable } from './pressable.tsx';

test.each([
  { keys: '{Enter}', name: 'Enter' },
  { keys: ' ', name: 'Space' },
])('it calls its handler on $name', async (row) => {
  const user = userEvent.setup();
  const handleClick = mock(() => {});

  const rendered = render(
    <Pressable kind="plain" label="Call" onClick={handleClick} size="medium" />,
  );

  await user.tab();
  await user.keyboard(row.keys);

  const isFocused = document.activeElement === rendered.getByRole('button', { name: 'Call' });

  expect([isFocused, handleClick.mock.calls.length]).toStrictEqual([true, 1]);
});

test('it calls its handler on a click', async () => {
  const user = userEvent.setup();
  const handleClick = mock(() => {});

  const rendered = render(
    <Pressable kind="plain" label="Call" onClick={handleClick} size="medium" />,
  );

  await user.click(rendered.getByRole('button', { name: 'Call' }));

  expect(handleClick).toHaveBeenCalledTimes(1);
});

test('it calls no handler when disabled', async () => {
  const user = userEvent.setup();
  const handleClick = mock(() => {});

  const rendered = render(
    <Pressable disabled kind="plain" label="Call" onClick={handleClick} size="medium" />,
  );

  await user.click(rendered.getByRole('button', { name: 'Call' }));

  expect(handleClick).not.toHaveBeenCalled();
});
