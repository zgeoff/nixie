import { expect, test } from 'bun:test';
import { ActionFailureError } from '../../system/act/action-failure-error.ts';
import { describeMemoryError } from './describe-memory-error.ts';

function setupTest() {
  return {
    buildRefusal: (code: string) =>
      new ActionFailureError('memory.pin', {
        kind: 'refused',
        actionID: 'action-1',
        refusal: { code, message: "item mem1 can't be read; Robin can forget it" },
      }),
  };
}

test('it tells you that you can forget an item nixie cannot read, and leaves out the words for the assistant', () => {
  const ctx = setupTest();

  expect(describeMemoryError(ctx.buildRefusal('DAMAGED'))).toBe(
    "Nothing changed: nixie can't read this item. You can still forget it.",
  );
});

test('it gives the words a page has of its own for a code', () => {
  const ctx = setupTest();

  const words = describeMemoryError(ctx.buildRefusal('STALE_VERSION'), {
    STALE_VERSION: 'The fern item changed after the notice.',
  });

  expect(words).toBe('The fern item changed after the notice.');
});

test('it describes any other failure as every page does', () => {
  expect(describeMemoryError(new Error('the network dropped'))).toBe(
    'The change did not finish. nixie could not be reached. Check the connection, then try again.',
  );
});
