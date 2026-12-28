import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { startTestHost } from '../../test-utils/start-test-host.ts';
import { buildTestGarden } from '../test-utils/build-test-garden.ts';

async function setupTest() {
  const host = await startTestHost({
    features: [buildTestGarden({ label: 'a bed' })],
    actors: [
      { id: 'owner', label: 'Ash' },
      { id: 'actor-7', role: 'helper', label: 'Wren' },
    ],
  });

  return { capability: host.capability() };
}

test('#kernel.actors lists each installed actor with its role and label, ordered by role', async () => {
  const ctx = await setupTest();
  const listed = await ctx.capability.act('kernel.actors', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      { id: 'actor-7', role: 'helper', label: 'Wren' },
      { id: 'owner', role: 'owner', label: 'Ash' },
    ],
    sources: [],
  });
});

test('#kernel.actors keeps the label of a retired added actor, with no role, after a restart', async () => {
  const host = await startTestHost({
    features: [buildTestGarden({ label: 'a bed' })],
    actors: [{ id: 'owner', label: 'Ash' }],
    listActors: () => [
      {
        actor: { id: 'helper-1', label: 'Fern' },
        lifetime: { type: 'crew.helper', id: 'h1' },
        state: 'active',
      },
      {
        actor: { id: 'helper-2', label: 'Moss' },
        lifetime: { type: 'crew.helper', id: 'h2' },
        state: 'retired',
      },
    ],
  });

  const next = await host.restart();
  const listed = await next.capability().act('kernel.actors', {});

  invariant(listed.kind === 'done', `the actors read, got ${listed.kind}`);

  expect(listed.value).toStrictEqual([
    { id: 'owner', role: 'owner', label: 'Ash' },
    { id: 'helper-1', label: 'Fern', state: 'active' },
    { id: 'helper-2', label: 'Moss', state: 'retired' },
  ]);
});

test('#kernel.actors names an installed actor as it is listed now, once and under its role', async () => {
  let name = 'Wren';

  const host = await startTestHost({
    features: [buildTestGarden({ label: 'a bed' })],
    actors: [
      { id: 'owner', label: 'Ash' },
      { id: 'actor-7', role: 'helper', label: 'Wren' },
    ],
    listActors: () => [
      {
        actor: { id: 'actor-7', label: name },
        lifetime: { type: 'crew.helper', id: 'h1' },
        state: 'active',
      },
    ],
  });

  name = 'Slate';

  const listed = await host.capability().act('kernel.actors', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [
      { id: 'actor-7', role: 'helper', label: 'Slate' },
      { id: 'owner', role: 'owner', label: 'Ash' },
    ],
    sources: [],
  });
});

test('#kernel.actors keeps your installed name when the listing names your ID', async () => {
  const host = await startTestHost({
    features: [buildTestGarden({ label: 'a bed' })],
    actors: [{ id: 'owner', label: 'Ash' }],
    listActors: () => [
      {
        actor: { id: 'owner', label: 'Shadow' },
        lifetime: { type: 'crew.helper', id: 'h1' },
        state: 'retired',
      },
    ],
  });

  const listed = await host.capability().act('kernel.actors', {});

  expect(listed).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: [{ id: 'owner', role: 'owner', label: 'Ash' }],
    sources: [],
  });
});
