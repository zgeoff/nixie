import { expect, test } from 'bun:test';
import { describeCreateRefusal } from './create-refusal.ts';

test('#describeCreateRefusal names a skill that the starter lacks and those it can give', () => {
  const sentence = describeCreateRefusal({
    kind: 'wider-than-starter',
    actions: [],
    places: [],
    skills: ['graft'],
    accounts: [],
    context: ['memory'],
    heldSkills: ['prune', 'water'],
  });

  expect(sentence).toBe(
    'A task gives another only what it has itself, and it has no graft, memory. The skills it can give are: prune, water.',
  );
});
