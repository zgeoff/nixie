import { expect, onTestFinished, spyOn, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { CopyValue } from './copy-value.tsx';

test('it copies the value and says so', async () => {
  const user = userEvent.setup();
  const rendered = render(<CopyValue label="Code" value="BEAN-4410" />);

  await user.click(rendered.getByRole('button', { name: 'Copy' }));

  const answer = await rendered.findByRole('status');
  const copied = await navigator.clipboard.readText();

  expect({ answer: answer.textContent, copied }).toStrictEqual({
    answer: 'Copied.',
    copied: 'BEAN-4410',
  });
});

test('it selects the value when the browser refuses to copy it', async () => {
  const user = userEvent.setup();
  const rendered = render(<CopyValue label="Code" value="BEAN-4410" />);
  const writeText = spyOn(navigator.clipboard, 'writeText');

  writeText.mockRejectedValue(new Error('no clipboard'));

  onTestFinished(() => {
    writeText.mockRestore();
  });

  await user.click(rendered.getByRole('button', { name: 'Copy' }));

  const answer = await rendered.findByRole('alert');

  expect({ answer: answer.textContent, selected: String(getSelection()) }).toStrictEqual({
    answer: 'Your browser did not copy it. It is selected, so copy it yourself.',
    selected: 'BEAN-4410',
  });
});

test('it drops its answer once the value changes', async () => {
  const user = userEvent.setup();
  const rendered = render(<CopyValue label="Code" value="BEAN-4410" />);

  await user.click(rendered.getByRole('button', { name: 'Copy' }));
  await rendered.findByRole('status');

  rendered.rerender(<CopyValue label="Code" value="PEA-2207" />);

  expect(rendered.queryByRole('status')).toBeNull();
});
