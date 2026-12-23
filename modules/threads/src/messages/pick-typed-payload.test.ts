import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { z } from 'zod';
import { createMessageType } from './create-message-type.ts';
import { pickTypedPayload } from './pick-typed-payload.ts';

function setupTest() {
  const rang = createMessageType({ value: z.object({ isLate: z.boolean() }) });

  return {
    read: (type: string, value: JsonObject) =>
      pickTypedPayload(
        { from_kind: 'feature', type },
        { kind: 'present', payload: { type, value } },
        new Map([['clock.rang', rang]]),
      ),
  };
}

test('it reads a value by the schema of its type, and drops a field that the type does not know', () => {
  const ctx = setupTest();

  expect(ctx.read('clock.rang', { isLate: true, bell: 'brass' })?.value).toStrictEqual({
    isLate: true,
  });
});

test('it gives nothing for a value that its type does not take', () => {
  const ctx = setupTest();

  expect(ctx.read('clock.rang', { isLate: 'false' })).toBeNull();
});

test('it gives the stored value of a type whose feature is gone', () => {
  const ctx = setupTest();

  expect(ctx.read('kiln.fired', { isLate: 'false' })?.value).toStrictEqual({ isLate: 'false' });
});
