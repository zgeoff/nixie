import { expect, test } from 'bun:test';
import { makeAddSilence } from './make-add-silence.ts';

test('it has a change go again after one silence, and asks you after the next', () => {
  const addSilence = makeAddSilence();
  const ends = [addSilence('send-1', 1), addSilence('send-1', 2)];

  expect(ends).toStrictEqual(['missing', 'unknown']);
});

test('it counts a try that Google limited as no silence', () => {
  const addSilence = makeAddSilence();

  expect(addSilence('send-1', 3)).toBe('missing');
});

test('it counts the silences of each send alone', () => {
  const addSilence = makeAddSilence();

  addSilence('send-1', 1);

  expect(addSilence('send-2', 1)).toBe('missing');
});

test('it asks you after the last try, so the change never ends as one that failed', () => {
  const addSilence = makeAddSilence();

  expect(addSilence('send-1', 5)).toBe('unknown');
});
