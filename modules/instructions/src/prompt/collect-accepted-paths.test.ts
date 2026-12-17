import { expect, test } from 'bun:test';
import { collectAcceptedPaths } from './collect-accepted-paths.ts';

test("it accepts the prompt's own paths and no part in its first part", () => {
  expect(collectAcceptedPaths('session', 'persona')).toStrictEqual(['persona', 'owner.name']);
});

test('it accepts each earlier part in a later part', () => {
  expect(collectAcceptedPaths('session', 'safety')).toStrictEqual([
    'persona',
    'owner.name',
    'parts.persona',
    'parts.conversation',
    'parts.placementMemory',
    'parts.placementReminder',
    'parts.placementSkill',
    'parts.placementNote',
    'parts.placementTask',
    'parts.placement',
    'parts.output',
    'parts.safetyDelivered',
  ]);
});

test('it accepts every part in the template', () => {
  expect(collectAcceptedPaths('task', null)).toStrictEqual([
    'persona',
    'owner.name',
    'task.name',
    'task.brief',
    'task.reportTargetSentence',
    'task.asks',
    'task.endSentences',
    'parts.persona',
    'parts.frame',
    'parts.inputs',
    'parts.instructions',
    'parts.safety',
  ]);
});

test('it fails on a part that the prompt does not have', () => {
  expect(() => collectAcceptedPaths('task', 'tone')).toThrowWithMessage(
    Error,
    'Invariant failed: the task prompt has no part tone',
  );
});
