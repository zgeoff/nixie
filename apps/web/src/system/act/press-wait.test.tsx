import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { PressWait } from './press-wait.tsx';

test('it says that a press waits for your passkey', () => {
  const rendered = render(<PressWait press={{ state: 'waiting-for-tap', openSheet: null }} />);

  expect(rendered.getByRole('status')).toHaveTextContent(/^This waits for your passkey\.$/u);
});

test('it opens the sheet from its button when the browser wanted a press', async () => {
  const openSheet = mock<() => void>();
  const rendered = render(<PressWait press={{ state: 'waiting-for-tap', openSheet }} />);

  await userEvent.click(rendered.getByRole('button', { name: 'Use your passkey' }));

  expect(openSheet).toHaveBeenCalledTimes(1);
});
