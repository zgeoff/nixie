import { expect, test } from 'bun:test';
import { nameInstructionsSubject } from './name-instructions-subject.ts';

test.each([
  ['persona', 'the persona'],
  ['session/output', 'the part “output” of “The conversation”'],
  ['call/placementMemory', 'the part “placement memory” of “Calls”'],
  ['7c1f8a52-0b1e-4f0e-9f43-2f6f3c1f6a11', 'the instructions'],
])('it names %s as %s', async (id, name) => {
  const named = await nameInstructionsSubject({ type: 'instructions.prompt', id });

  expect(named).toBe(name);
});
