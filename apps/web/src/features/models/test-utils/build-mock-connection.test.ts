import { expect, test } from 'bun:test';
import { buildMockConnection } from './build-mock-connection.ts';

test('it connects an account without permission until the test gives it one', () => {
  expect(buildMockConnection({ label: 'Willows' })).toMatchObject({
    label: 'Willows',
    state: 'connected',
    permissions: [],
  });
});
