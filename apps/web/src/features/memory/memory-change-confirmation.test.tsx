import { expect, test } from 'bun:test';
import { renderSignedInMarkup } from '../../system/test-utils/render-signed-in-markup.tsx';
import { MemoryChangeConfirmation } from './memory-change-confirmation.tsx';

test.each([
  [
    'forget',
    '<span>Forget this item for good? You cannot undo it. Its text goes from every version. Backups you&#x27;ve already made keep it until you delete them. It applies to version 3.</span><button type="button">Forget for good</button>',
  ],
  [
    'retire',
    '<span>Retire this item? Recalls stop finding it, and you can restore it. It applies to version 3.</span><button type="button">Retire this item</button>',
  ],
] as const)('it says what a %s does before you confirm it', (change, expected) => {
  const markup = renderSignedInMarkup(
    <MemoryChangeConfirmation
      change={change}
      itemID="item-1"
      onClosed={() => {}}
      onForgotten={() => {}}
      version={3}
    />,
  );

  expect(markup).toInclude(expected);
});
