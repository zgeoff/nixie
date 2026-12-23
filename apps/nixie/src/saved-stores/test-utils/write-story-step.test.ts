import { expect, test } from 'bun:test';
import { writeStoryStep } from './write-story-step.ts';

test('it returns the answer of the kind the story needs', async () => {
  const nixie = { act: () => Promise.resolve({ kind: 'sown', bed: 'north' }) };

  const output = await writeStoryStep(nixie, 'sown', 'garden.sow', { plant: 'pea' });

  expect(output).toStrictEqual({ kind: 'sown', bed: 'north' });
});

test('it throws for an answer of another kind', () => {
  const nixie = { act: () => Promise.resolve({ kind: 'not-found' }) };

  expect(() => writeStoryStep(nixie, 'sown', 'garden.sow', { plant: 'pea' })).toThrow(
    'garden.sow answered not-found, and the story needs sown',
  );
});
