import { expect, test } from 'bun:test';
import { buildMockSession } from './build-mock-session.ts';

test('it builds a session at work with the parts you name', () => {
  expect(buildMockSession({ name: 'Oil the hinge' })).toMatchObject({
    name: 'Oil the hinge',
    state: 'running',
    isFollowed: true,
  });
});
