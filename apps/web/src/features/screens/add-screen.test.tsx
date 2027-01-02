import { expect, test } from 'bun:test';
import { userEvent } from '@testing-library/user-event';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { buildStubTimer } from '../../system/test-utils/build-stub-timer.ts';
import { render } from '../../system/test-utils/render.tsx';
import { AddScreen } from './add-screen.tsx';

test('it asks for a new code when you press again after no answer', async () => {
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

  await user.click(page.getByRole('button', { name: 'Add a screen' }));

  const button = page.getByRole('button', { name: 'Get a code' });

  await user.click(button);
  await page.findByRole('alert');

  stub.updateValue('devices.issue-code', { kind: 'reused' });

  await user.click(button);
  await page.findByText('The code did not come. Ask again.');

  expect(stub.calls).toStrictEqual([
    {
      operation: 'devices.issue-code',
      input: { clientActionID: expect.toBeString(), sessionKind: 'screen' },
    },
    {
      operation: 'devices.issue-code',
      input: { clientActionID: expect.toBeString(), sessionKind: 'screen' },
    },
  ]);

  expect(stub.calls[1]?.input).not.toStrictEqual(stub.calls[0]?.input);
});

test('it keeps a code on screen after a press outside, and drops it once you close', async () => {
  const stub = buildStubNixie({
    'devices.issue-code': { kind: 'issued', code: 'FERN-4K8P', expiresAtMs: 1_900_000_000_000 },
  });

  const user = userEvent.setup();
  const page = render(<AddScreen />, { nixie: stub.nixie });

  await user.click(page.getByRole('button', { name: 'Add a screen' }));
  await user.click(page.getByRole('button', { name: 'Get a code' }));
  await page.findByText('FERN-4K8P');
  await user.click(page.getByRole('dialog', { name: 'Add a screen' }));

  const isKept = page.queryByText('FERN-4K8P') !== null;

  await user.click(page.getByRole('button', { name: 'Close' }));
  await user.click(page.getByRole('button', { name: 'Add a screen' }));

  expect({ isKept, isGone: page.queryByText('FERN-4K8P') === null }).toStrictEqual({
    isGone: true,
    isKept: true,
  });
});
