import { expect, test } from 'bun:test';
import { toItemID } from '../items/to-item-id.ts';
import { buildMockLabelRow } from '../test-utils/build-mock-label-row.ts';
import { buildMovePlan } from './build-move-plan.ts';

test('it moves a whole topic with its sub-topics, in any case, and leaves a topic that only starts alike', () => {
  const plan = buildMovePlan(
    [
      buildMockLabelRow({ itemID: 'a', topic: 'Places' }),
      buildMockLabelRow({ itemID: 'b', topic: 'places/Library' }),
      buildMockLabelRow({ itemID: 'c', topic: 'Places of work' }),
      buildMockLabelRow({ itemID: 'd', topic: 'Places', subject: 'shared' }),
    ],
    { from: { topic: 'PLACES', subject: 'owner' }, to: { topic: 'Town', subject: 'owner' } },
  );

  expect(plan).toMatchObject({
    kind: 'planned',
    topic: 'Town',
    moves: [
      { row: { itemID: 'a' }, toTopic: 'Town' },
      { row: { itemID: 'b' }, toTopic: 'Town/Library' },
    ],
  });
});

test('it gives the new topic the spelling that an item already has', () => {
  const plan = buildMovePlan(
    [
      buildMockLabelRow({ itemID: 'a', topic: 'Places' }),
      buildMockLabelRow({ itemID: 'b', topic: 'Town' }),
    ],
    { items: [toItemID('a')], to: { topic: 'TOWN', subject: 'owner' } },
  );

  expect(plan).toMatchObject({ kind: 'planned', topic: 'Town' });
});

test('it counts an emoji as one character of the new topic', () => {
  const plan = buildMovePlan([buildMockLabelRow({ itemID: 'a', topic: 'Places/🏠' })], {
    from: { topic: 'Places', subject: 'owner' },
    to: { topic: '🌧'.repeat(38), subject: 'owner' },
  });

  expect(plan).toMatchObject({ kind: 'planned', moves: [{ toTopic: `${'🌧'.repeat(38)}/🏠` }] });
});

test.each([
  [
    'no item has the topic',
    {
      from: { topic: 'Food', subject: 'owner' as const },
      to: { topic: 'Town', subject: 'owner' as const },
    },
    'empty-move',
  ],
  [
    'every item is there already',
    {
      from: { topic: 'Places', subject: 'owner' as const },
      to: { topic: 'places', subject: 'owner' as const },
    },
    'same-topic',
  ],
  [
    'the new topic is too long with a sub-topic',
    {
      from: { topic: 'Places', subject: 'owner' as const },
      to: { topic: 'T'.repeat(40), subject: 'owner' as const },
    },
    'topic-too-long',
  ],
  [
    'a pinned item would change its subject',
    {
      from: { topic: 'Places', subject: 'owner' as const },
      to: { topic: 'Places', subject: 'shared' as const },
    },
    'pinned-subject-move',
  ],
  [
    'a named item is not held',
    { items: [toItemID('gone')], to: { topic: 'Town', subject: 'owner' as const } },
    'not-found',
  ],
  [
    'the new topic holds an invisible character',
    {
      items: [toItemID('a')],
      to: { topic: `To${String.fromCodePoint(0x20_0b)}wn`, subject: 'owner' as const },
    },
    'invisible-character',
  ],
])('it refuses a move when %s', (_, input, kind) => {
  const plan = buildMovePlan(
    [
      buildMockLabelRow({ itemID: 'a', topic: 'Places/Library' }),
      buildMockLabelRow({ itemID: 'b', topic: 'Places', isPinned: true }),
    ],
    input,
  );

  expect(plan).toMatchObject({ kind: 'refused', refusal: { kind } });
});
