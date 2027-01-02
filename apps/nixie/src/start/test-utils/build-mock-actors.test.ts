import { expect, test } from 'bun:test';
import { NIXIE_ROLES } from '../constants.ts';
import { buildMockActors } from './build-mock-actors.ts';

test('it builds an actor for each role the distribution declares, each with its own ID', () => {
  const actors = buildMockActors();

  expect({
    roles: Object.keys(actors),
    ids: new Set(Object.values(actors).map((actor) => actor.id)).size,
  }).toStrictEqual({ roles: Object.keys(NIXIE_ROLES), ids: Object.keys(NIXIE_ROLES).length });
});
