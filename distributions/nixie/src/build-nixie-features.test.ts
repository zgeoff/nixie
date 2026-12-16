import { expect, test } from 'bun:test';
import { nixieGrants } from './build-nixie-features.ts';

test('it refuses a change that would widen the assistant grant at run time', () => {
  const isWidened = Reflect.set(
    nixieGrants.assistant,
    nixieGrants.assistant.length,
    'conversation.forget',
  );

  expect(isWidened).toBeFalse();
});
