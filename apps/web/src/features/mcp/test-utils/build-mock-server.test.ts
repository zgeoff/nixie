import { expect, test } from 'bun:test';
import { buildMockServer } from './build-mock-server.ts';

test('it builds a server that you signed in to, with what the test gives over it', () => {
  expect(buildMockServer({ name: 'meadow' })).toMatchObject({
    name: 'meadow',
    access: 'signed-in',
  });
});
