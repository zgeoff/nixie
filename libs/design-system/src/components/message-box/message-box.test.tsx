import { expect, mock, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { MessageBox } from './message-box.tsx';

test('it sends the trimmed text on Enter, then clears the field', async () => {
  const user = userEvent.setup();
  const handleSend = mock<(text: string) => void>();
  const rendered = render(<MessageBox onSend={handleSend} />);
  const field = rendered.getByRole('textbox', { name: 'Message' });

  await user.type(field, '  water the fern {Enter}');

  expect([handleSend.mock.calls, field.getAttribute('value')]).toStrictEqual([
    [['water the fern']],
    '',
  ]);
});

test('it sends the trimmed text on Send, then clears the field', async () => {
  const user = userEvent.setup();
  const handleSend = mock<(text: string) => void>();
  const rendered = render(<MessageBox onSend={handleSend} />);
  const field = rendered.getByRole('textbox', { name: 'Message' });

  await user.type(field, ' water the fern ');
  await user.click(rendered.getByRole('button', { name: 'Send' }));

  expect([handleSend.mock.calls, field.getAttribute('value')]).toStrictEqual([
    [['water the fern']],
    '',
  ]);
});

test('it sends no empty text, and focuses the field', async () => {
  const user = userEvent.setup();
  const handleSend = mock<(text: string) => void>();
  const rendered = render(<MessageBox onSend={handleSend} />);

  await user.click(rendered.getByRole('button', { name: 'Send' }));

  expect([handleSend.mock.calls, document.activeElement]).toStrictEqual([
    [],
    rendered.getByRole('textbox', { name: 'Message' }),
  ]);
});
