import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { SubmitEvent } from 'react';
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

test('it keeps the focus and refuses a second press when a press turns it off', async () => {
  const user = userEvent.setup();
  const handleClick = mock(() => {});
  const page = render(<Pressable kind="plain" label="Call" onClick={handleClick} size="medium" />);
  const button = page.getByRole('button', { name: 'Call' });

  await user.click(button);

  page.rerender(
    <Pressable disabled kind="plain" label="Call" onClick={handleClick} size="medium" />,
  );

  await user.keyboard('{Enter}');

  expect({
    isOff: button.getAttribute('aria-disabled'),
    isOutOfReach: button.hasAttribute('disabled'),
    presses: handleClick.mock.calls.length,
  }).toStrictEqual({ isOff: 'true', isOutOfReach: false, presses: 1 });

  expect(button).toHaveFocus();
});

test('it sends no form again while it is off and holds the focus', async () => {
  const user = userEvent.setup();

  const handleSubmit = mock((event: SubmitEvent) => {
    event.preventDefault();
  });

  const page = render(
    <form onSubmit={handleSubmit}>
      <Pressable kind="sky" label="Save" size="medium" type="submit" />
    </form>,
  );

  await user.click(page.getByRole('button', { name: 'Save' }));

  page.rerender(
    <form onSubmit={handleSubmit}>
      <Pressable disabled kind="sky" label="Save" size="medium" type="submit" />
    </form>,
  );

  await user.keyboard('{Enter}');

  expect(handleSubmit).toHaveBeenCalledTimes(1);
});

test('it leaves the tab order once the focus moves on from it while it is off', async () => {
  const user = userEvent.setup();

  const page = render(
    <>
      <Pressable kind="plain" label="Call" size="medium" />
      <Pressable kind="plain" label="Write" size="medium" />
    </>,
  );

  await user.click(page.getByRole('button', { name: 'Call' }));

  page.rerender(
    <>
      <Pressable disabled kind="plain" label="Call" size="medium" />
      <Pressable kind="plain" label="Write" size="medium" />
    </>,
  );

  await user.tab();
  await user.tab({ shift: true });

  expect(page.getByRole('button', { name: 'Call' })).toBeDisabled();
  expect(page.getByRole('button', { name: 'Call' })).not.toHaveFocus();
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
