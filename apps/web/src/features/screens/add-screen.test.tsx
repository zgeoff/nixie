import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AddScreen } from './add-screen.tsx';

test('it retries a lost request under the same input ID until the screen gets an answer', async () => {
  const timer = buildStubTimer();
  const stub = buildStubNixie({});

  stub.loseAnswer('devices.issue-code');

  stub.updateValueByInput('devices.issue-code', () => {
    timer.advance(60_000);

    return { kind: 'reused' };
  });

  const user = userEvent.setup();

  const page = render(<AddScreen />, {
    nixie: { ...stub.nixie, now: timer.now, startTimer: timer.startTimer },
  });

  const button = page.getByRole('button', { name: 'Get a code' });

  await user.click(button);
  await page.findByRole('alert');

  stub.updateValue('devices.issue-code', { kind: 'reused' });

  await user.click(button);
  await page.findByText('The code did not come. Ask again.');
  await user.click(button);
  await page.findByText('The code did not come. Ask again.');

  expect(stub.calls).toHaveLength(3);
  expect(stub.calls[1]).toStrictEqual(stub.calls[0]);
  expect(stub.calls[2]?.input).not.toStrictEqual(stub.calls[0]?.input);
});
