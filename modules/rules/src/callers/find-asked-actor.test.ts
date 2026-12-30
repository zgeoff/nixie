import { expect, test } from 'bun:test';
import { buildMockCallers } from '../test-utils/build-mock-callers.ts';
import { findAskedActor } from './find-asked-actor.ts';

test.each<[string, string | null]>([
  ['you', 'owner'],
  ['agn_4t9q', 'actor-1'],
  ['a-1', 'actor-1'],
  ['host', 'actor-host'],
  ['system/mail', 'system/mail'],
  ['system/', null],
  ['system/maill', null],
  ['actor-1', null],
])('#findAskedActor reads %s', (askedBy, actorID) => {
  expect(findAskedActor(askedBy, 'owner', buildMockCallers())).toBe(actorID);
});
