import { expect, test } from 'bun:test';
import { buildTextAnswer } from './build-text-answer.ts';
import { joinAnswers } from './join-answers.ts';

test('it joins every answer that has no message between it and the next', () => {
  const joined = joinAnswers([
    { role: 'user', text: 'What is on the shelf?' },
    buildTextAnswer('Let me look.'),
    buildTextAnswer('One more shelf.'),
    buildTextAnswer('Jam.'),
    { role: 'user', text: 'And below?' },
    buildTextAnswer('Honey.'),
  ]);

  expect(joined).toStrictEqual([
    { role: 'user', text: 'What is on the shelf?' },
    buildTextAnswer('Let me look.\n\nOne more shelf.\n\nJam.'),
    { role: 'user', text: 'And below?' },
    buildTextAnswer('Honey.'),
  ]);
});
