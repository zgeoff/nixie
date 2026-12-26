import { expect, test } from 'bun:test';
import { render } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { TranscriptSwitch } from './transcript-switch.tsx';

test.each([
  ['on', false, true],
  ['off', true, false],
])('it asks to turn the records %s when pressed', async (_title, isOn, asked) => {
  const user = userEvent.setup();
  const changes: boolean[] = [];

  const rendered = render(
    <TranscriptSwitch
      isOn={isOn}
      onChange={(next) => {
        changes.push(next);
      }}
    />,
  );

  await user.click(rendered.getByRole('checkbox', { name: 'Show what the model was sent' }));

  expect(changes).toStrictEqual([asked]);
});
