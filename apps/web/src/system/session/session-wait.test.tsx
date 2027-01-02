import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionWait } from './session-wait.tsx';

test('it tells you how the browser retries and lets you try sooner by keyboard', async () => {
  const user = userEvent.setup();
  const retry = mock<() => void>();
  const rendered = render(<SessionWait onRetry={retry} text="The connection dropped." />);

  expect(rendered.getByRole('heading', { level: 1 })).toHaveTextContent('Waiting for nixie');
  expect(rendered.getByRole('alert')).toHaveTextContent('The connection dropped.');

  await user.tab();

  const button = rendered.getByRole('button', { name: 'Try now' });

  expect(button).toHaveFocus();

  expect(button).toHaveAccessibleDescription(
    'This browser stays signed in and tries again by itself.',
  );

  await user.keyboard('{Enter}');

  expect(retry).toHaveBeenCalledOnce();
});
