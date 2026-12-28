import { expect, test } from 'bun:test';
import { CatchUpContext } from '../../system/live/catch-up-context.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { render } from '../../system/test-utils/render.tsx';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';
import { buildMockMemoryItem } from './test-utils/build-mock-memory-item.ts';

test('it says before a forget that the model provider keeps what nixie sent it', () => {
  const rendered = render(
    <MemoryChangeConfirmation
      change="forget"
      item={buildMockMemoryItem()}
      onClosed={() => {}}
      onForgotten={() => {}}
      version={1}
    />,
    { nixie: buildStubNixie({}).nixie },
  );

  expect(rendered.getByText(/^Forget this item for good\?/u)).toHaveTextContent(
    'The model provider keeps anything nixie already sent it.',
  );
});

test('it does not let you forget an item while the page catches up', () => {
  const rendered = render(
    <CatchUpContext value={{ late: ['memory.recall'], addWait: () => () => {}, isWaiting: true }}>
      <MemoryChangeConfirmation
        change="forget"
        item={buildMockMemoryItem()}
        onClosed={() => {}}
        onForgotten={() => {}}
        version={1}
      />
    </CatchUpContext>,
    {
      nixie: buildStubNixie({}).nixie,
      modules: [],
    },
  );

  expect(rendered.getByRole('button', { name: 'Forget for good' })).toBeDisabled();
});
