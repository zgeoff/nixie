import { expect, test } from 'bun:test';
import { collectAcceptedPaths } from './collect-accepted-paths';

test("it accepts the prompt's own paths and no part in its first part", () => {
  expect(collectAcceptedPaths('compaction', 'instruction')).toStrictEqual([
    'owner.name',
    'owner.nameAtSentenceStart',
    'summary.words',
  ]);
});

test('it accepts each earlier part in a later part', () => {
  expect(collectAcceptedPaths('session', 'safety')).toStrictEqual([
    'persona',
    'skillCatalog',
    'owner.name',
    'deferredTools',
    'parts.conversation',
    'parts.skillCatalog',
    'parts.placementReminder',
    'parts.placement',
    'parts.placementTask',
    'parts.deferredTools',
    'parts.output',
  ]);
});

test('it accepts every part in the template', () => {
  expect(collectAcceptedPaths('compaction', null)).toStrictEqual([
    'owner.name',
    'owner.nameAtSentenceStart',
    'summary.words',
    'parts.instruction',
    'parts.safety',
  ]);
});

test('it fails on a part that the prompt does not have', () => {
  expect(() => collectAcceptedPaths('compaction', 'tone')).toThrowWithMessage(
    Error,
    'Invariant failed: the compaction prompt has no part tone',
  );
});
