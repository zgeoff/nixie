import { expect, test } from 'bun:test';
import { listSessionKinds } from './list-session-kinds.ts';
import { buildMockActors } from './test-utils/build-mock-actors.ts';

test('it has no reader kind without a reader token, so no sign-in code can name one', () => {
  const kinds = listSessionKinds(buildMockActors(), false);

  expect(kinds.map((kind) => kind.name)).toStrictEqual(['app', 'screen']);
});

test('it gives readers an actor of their own and no feed once there is a token', () => {
  const actors = buildMockActors();

  expect(listSessionKinds(actors, true)).toStrictEqual([
    { name: 'app', actor: actors.owner, hasFeed: true },
    { name: 'screen', actor: actors.screen, staysWhileOpen: true },
    { name: 'reader', actor: actors.reader },
  ]);
});
