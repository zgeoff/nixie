import { expect, test } from 'bun:test';
import { parseStoredReference, storedReference } from './stored-reference';

test.each(['stored:work-key', 'stored:a1', 'stored:0'])('it accepts %s', (reference) => {
  expect(storedReference.safeParse(reference).success).toBe(true);
});

test.each(['work-key', 'stored:', 'stored:Work', 'stored:-a', 'stored:a b', 'deployment:a'])(
  'it refuses %p',
  (reference) => {
    expect(storedReference.safeParse(reference).success).toBe(false);
  },
);

test('it accepts a name of 100 characters', () => {
  expect(storedReference.safeParse(`stored:${'a'.repeat(100)}`).success).toBe(true);
});

test('it refuses a name of 101 characters', () => {
  expect(storedReference.safeParse(`stored:${'a'.repeat(101)}`).success).toBe(false);
});

test('#parseStoredReference reads the name of a stored reference', () => {
  expect(parseStoredReference('stored:work-key')).toBe('work-key');
});

test('#parseStoredReference reads no name from a deployment reference', () => {
  expect(parseStoredReference('deployment:work-key')).toBeNull();
});
