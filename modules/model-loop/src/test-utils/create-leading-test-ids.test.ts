import { expect, test } from 'bun:test';
import { createLeadingTestIDs } from './create-leading-test-ids.ts';

test('it draws IDs that differ in their first group, in counting order', () => {
  const ids = createLeadingTestIDs();

  expect([ids.uuid(), ids.uuid()]).toStrictEqual([
    '00000001-0000-4000-8000-000000000000',
    '00000002-0000-4000-8000-000000000000',
  ]);
});
