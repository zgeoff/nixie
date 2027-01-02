import { expect, test } from 'bun:test';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import type { WaitForPress } from './types.ts';
import { useLockChange } from './use-lock-change.ts';

function setupTest() {
  const stub = buildStubNixie({});

  return {
    show: (run: (waitForPress: WaitForPress) => Promise<null>) => {
      const ChangeButton = (): ReactNode => {
        const lock = useLockChange();

        return (
          <button
            onClick={() => {
              lock.change.mutate(() => run(lock.waitForPress));
            }}
            type="button"
          >
            Change the locks
          </button>
        );
      };

      return render(<ChangeButton />, { nixie: stub.nixie });
    },
  };
}

test('it ends a change whose press the browser wants only after the page closed', async () => {
  const ctx = setupTest();
  const sheet = Promise.withResolvers<void>();
  const ended = Promise.withResolvers<string>();

  const rendered = ctx.show(async (waitForPress) => {
    await sheet.promise;

    try {
      await waitForPress();
    } finally {
      ended.resolve('the key is overwritten');
    }

    return null;
  });

  await userEvent.click(rendered.getByRole('button', { name: 'Change the locks' }));

  rendered.unmount();
  sheet.resolve();

  await expect(ended.promise).resolves.toBe('the key is overwritten');
});
