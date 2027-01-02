import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { Notice } from './notice.tsx';

test('it hides its mark from a screen reader, which reads the words and the action', () => {
  const rendered = render(
    <Notice action={<button type="button">Choose a bed</button>} title="Pick a bed" tone="pink">
      The seedlings wait.
    </Notice>,
  );

  expect({
    action: rendered.getByRole('button').textContent,
    mark: rendered.getByText('!').getAttribute('aria-hidden'),
  }).toStrictEqual({ action: 'Choose a bed', mark: 'true' });
});
