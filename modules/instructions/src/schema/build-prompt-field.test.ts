import { expect, test } from 'bun:test';
import { buildPromptField } from './build-prompt-field.ts';

test('it says what the persona and each prompt is for, and names one that says nothing of itself', () => {
  const field = buildPromptField({
    compaction: { about: 'the instruction that shortens a long conversation' },
    label: {},
  });

  expect(field.description).toBe(
    "The prompt: persona for who you are, session for the conversation's own prompt, instructions for guidance specific to one agent, shared for the explanation every agent reads, compaction for the instruction that shortens a long conversation, label, or another that instructions_list names.",
  );
});
