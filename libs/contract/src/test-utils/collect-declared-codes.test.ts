import { expect, test } from 'bun:test';
import { oc } from '@orpc/contract';
import { collectDeclaredCodes } from './collect-declared-codes';

test('it collects the codes of each procedure under a router', () => {
  const router = {
    garden: {
      water: oc.errors({ NOT_READY: { message: 'The bed is not dug yet' } }),
      beds: { list: oc.errors({ NOT_READY: {}, CLOSED: {} }) },
    },
    shed: oc,
  };

  expect(collectDeclaredCodes(router)).toStrictEqual(['NOT_READY', 'NOT_READY', 'CLOSED']);
});
