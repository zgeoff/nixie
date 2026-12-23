import { expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { PasskeyAnswer } from '../passkeys/create-passkey-desk.ts';
import { buildStubLock } from '../test-utils/build-stub-lock.ts';
import { buildStubNixie } from '../test-utils/build-stub-nixie.ts';
import { render } from '../test-utils/render.tsx';
import { LockNotice } from './lock-notice.tsx';

test.each<[string, PasskeyAnswer, number]>([
  ['locks after you add the first passkey', 'added', 1],
  ['leaves the browser open when you add none', 'left', 0],
])('it %s', async (_name, answer, presses) => {
  const nixie = buildStubNixie({}).nixie;
  const lock = buildStubLock();
  const asked = { count: 0 };

  render(<LockNotice className="" />, {
    nixie: {
      ...nixie,
      passkeys: {
        ...nixie.passkeys,
        request: () => {
          asked.count += 1;

          return Promise.resolve(answer);
        },
      },
    },
    lock: lock.lock,
  });

  await act(async () => {
    lock.update({ kind: 'open', refusal: { kind: 'no-passkey' } });

    await Promise.resolve();
  });

  expect({ asked: asked.count, presses: lock.counts.presses }).toStrictEqual({ asked: 1, presses });
});

test('it says why a lock did not hold until you close it', async () => {
  const user = userEvent.setup();
  const stub = buildStubNixie({});
  const lock = buildStubLock();

  lock.update({ kind: 'open', refusal: { kind: 'other', reason: 'The gate is stuck.' } });

  const rendered = render(<LockNotice className="" />, { nixie: stub.nixie, lock: lock.lock });

  expect(rendered.getByRole('alert')).toHaveTextContent(
    'This browser did not lock. The gate is stuck.',
  );

  await user.click(rendered.getByRole('button', { name: 'Close' }));

  await waitFor(() => {
    expect(rendered.queryByRole('alert')).toBeNull();
  });
});
