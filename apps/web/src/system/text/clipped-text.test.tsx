import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { ClippedText } from './clipped-text.tsx';

test('it shows a text of 600 characters whole, with no button', () => {
  const rendered = render(<ClippedText label="Result" text={'x'.repeat(600)} />);

  expect(rendered.getByText('x'.repeat(600))).toBeVisible();
  expect(rendered.queryByRole('button')).toBeNull();
});

test('it cuts a longer text to 600 characters, and shows the rest when you ask', async () => {
  const user = userEvent.setup();
  const rendered = render(<ClippedText label="Result" text={`${'x'.repeat(4805)}the end`} />);
  const clipped = rendered.container.querySelector('pre')?.textContent;

  await user.click(rendered.getByRole('button', { name: 'Show all 4,812 characters' }));

  expect({
    clipped,
    opened: rendered.container.querySelector('pre')?.textContent,
  }).toStrictEqual({
    clipped: `${'x'.repeat(600)}…`,
    opened: `${'x'.repeat(4805)}the end`,
  });
});

test('it cuts an opened text again from a button above it', async () => {
  const user = userEvent.setup();
  const rendered = render(<ClippedText label="Result" text={`${'x'.repeat(2000)}the end`} />);

  await user.click(rendered.getByRole('button', { name: 'Show all 2,007 characters' }));

  const showLess = rendered.getByRole('button', { name: 'Show less' });
  const text = rendered.getByText(/the end/u);

  expect(showLess.compareDocumentPosition(text)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

  await user.click(showLess);

  expect(rendered.container).not.toHaveTextContent('the end');
});
