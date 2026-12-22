import { expect, test } from 'bun:test';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';

test('it does not let you forget an item while the page catches up', () => {
  const rendered = render(
    <CatchUpContext value={{ late: ['memory.recall'], addWait: () => () => {}, isWaiting: true }}>
      <MemoryChangeConfirmation
        change="forget"
        itemID="item-1"
        onClosed={() => {}}
        onForgotten={() => {}}
        version={1}
      />
    </CatchUpContext>,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
});
