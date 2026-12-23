import { expect, test } from 'bun:test';
import { parseStored } from '@heynixie/kernel';
import { z } from 'zod';
import { buildMockVersionEvent } from '../test-utils/build-mock-version-event.ts';
import { createCurrentBodies } from './create-current-bodies.ts';

function setupTest() {
  const storedBed = z.object({ body: z.object({ text: z.string() }) });

  return createCurrentBodies(
    'garden.bed',
    (kind, payload) => parseStored(kind, storedBed, payload).body,
  );
}

test('it holds the latest body of an item, and its state after a retire', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 2,
      kind: 'garden.bed-edited',
      version: 2,
      body: { text: 'Beans.' },
    }),
  );

  ctx.projection.apply(buildMockVersionEvent({ seq: 3, kind: 'garden.bed-retired', version: 2 }));

  expect(ctx.list()).toStrictEqual([
    { itemID: 'bed-1', version: 2, state: 'retired', body: { text: 'Beans.' } },
  ]);
});

test('it ignores an event it already holds when the replay feeds it again', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 2,
      kind: 'garden.bed-edited',
      version: 2,
      body: { text: 'Beans.' },
    }),
  );

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  expect(ctx.list()).toStrictEqual([
    { itemID: 'bed-1', version: 2, state: 'active', body: { text: 'Beans.' } },
  ]);
});

test('it drops an item whose current version is erased, and keeps one whose older version is', () => {
  const kept = setupTest();
  const dropped = setupTest();

  for (const ctx of [kept, dropped]) {
    ctx.projection.apply(
      buildMockVersionEvent({
        seq: 1,
        kind: 'garden.bed-written',
        version: 1,
        body: { text: 'Tomatoes.' },
      }),
    );

    ctx.projection.apply(
      buildMockVersionEvent({
        seq: 2,
        kind: 'garden.bed-edited',
        version: 2,
        body: { text: 'Beans.' },
      }),
    );
  }

  kept.projection.forget(buildMockVersionEvent({ seq: 1, kind: 'garden.bed-written', version: 1 }));

  dropped.projection.forget(
    buildMockVersionEvent({ seq: 2, kind: 'garden.bed-edited', version: 2 }),
  );

  expect({ kept: kept.list().length, dropped: dropped.list().length }).toStrictEqual({
    kept: 1,
    dropped: 0,
  });
});

test.each([
  ['body', { body: { text: 4 } }, {}],
  ['version', { body: { text: 'Beans.' } }, { clear: {} }],
])('it drops an item when it cannot read the %s of its current version', (_part, stored, lost) => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.apply({
    ...buildMockVersionEvent({ seq: 2, kind: 'garden.bed-edited', version: 2, ...stored }),
    ...lost,
  });

  expect(ctx.list()).toStrictEqual([]);
});

test('it holds a version that arrives after one it cannot read', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({ seq: 1, kind: 'garden.bed-written', version: 1, body: { text: 4 } }),
  );

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 2,
      kind: 'garden.bed-edited',
      version: 2,
      body: { text: 'Beans.' },
    }),
  );

  expect(ctx.list()).toStrictEqual([
    { itemID: 'bed-1', version: 2, state: 'active', body: { text: 'Beans.' } },
  ]);
});

test('it keeps a retired item retired after a version it cannot read', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.apply(buildMockVersionEvent({ seq: 2, kind: 'garden.bed-retired', version: 1 }));

  ctx.projection.apply(
    buildMockVersionEvent({ seq: 3, kind: 'garden.bed-edited', version: 2, body: { text: 4 } }),
  );

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 4,
      kind: 'garden.bed-edited',
      version: 3,
      body: { text: 'Beans.' },
    }),
  );

  expect(ctx.list()).toStrictEqual([
    { itemID: 'bed-1', version: 3, state: 'retired', body: { text: 'Beans.' } },
  ]);
});

test('it drops an item when the replay feeds its erased current version after the older one', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.forget(buildMockVersionEvent({ seq: 2, kind: 'garden.bed-edited', version: 2 }));

  expect(ctx.list()).toStrictEqual([]);
});

test('it keeps a retired item retired when the replay erases a version between two others', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.apply(buildMockVersionEvent({ seq: 2, kind: 'garden.bed-retired', version: 1 }));
  ctx.projection.forget(buildMockVersionEvent({ seq: 3, kind: 'garden.bed-edited', version: 2 }));

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 4,
      kind: 'garden.bed-edited',
      version: 3,
      body: { text: 'Beans.' },
    }),
  );

  expect(ctx.list()).toStrictEqual([
    { itemID: 'bed-1', version: 3, state: 'retired', body: { text: 'Beans.' } },
  ]);
});

test('it keeps an item retired when the replay erases its first version', () => {
  const ctx = setupTest();

  ctx.projection.forget(buildMockVersionEvent({ seq: 1, kind: 'garden.bed-written', version: 1 }));
  ctx.projection.apply(buildMockVersionEvent({ seq: 2, kind: 'garden.bed-retired', version: 1 }));

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 3,
      kind: 'garden.bed-edited',
      version: 2,
      body: { text: 'Beans.' },
    }),
  );

  expect(ctx.list()).toStrictEqual([
    { itemID: 'bed-1', version: 2, state: 'retired', body: { text: 'Beans.' } },
  ]);
});

test('it holds no item once cleared', () => {
  const ctx = setupTest();

  ctx.projection.apply(
    buildMockVersionEvent({
      seq: 1,
      kind: 'garden.bed-written',
      version: 1,
      body: { text: 'Tomatoes.' },
    }),
  );

  ctx.projection.clear();

  expect(ctx.list()).toStrictEqual([]);
});
