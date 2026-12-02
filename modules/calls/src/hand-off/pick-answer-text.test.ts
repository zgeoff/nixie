import { expect, test } from 'bun:test';
import { pickAnswerText } from './pick-answer-text';

test.each([
  {
    name: 'a turn that wrote text',
    replies: ['You have two things today.', ' ', 'The first is at nine.'],
    outcome: 'answered',
    expected: {
      text: 'You have two things today.\n\nThe first is at nine.',
      isFixedLine: false,
    },
  },
  {
    name: 'a turn that wrote no text',
    replies: [' '],
    outcome: 'answered',
    expected: { text: "I couldn't finish that one.", isFixedLine: true },
  },
  {
    name: 'a turn that failed',
    replies: ['half an answer'],
    outcome: 'failed',
    expected: { text: "I couldn't finish that one.", isFixedLine: true },
  },
  {
    name: 'a turn that ended on a proposal',
    replies: ['I have drafted the reply.'],
    outcome: 'proposed',
    expected: { text: "That needs your approval. I've put it on your screen.", isFixedLine: true },
  },
  {
    name: 'a turn that ended on a proposal and wrote no text',
    replies: [],
    outcome: 'proposed',
    expected: { text: "That needs your approval. I've put it on your screen.", isFixedLine: true },
  },
] as const)('#pickAnswerText picks the text for $name', (row) => {
  expect(
    pickAnswerText({
      replies: row.replies,
      outcome: row.outcome,
      lines: {
        couldntFinish: "I couldn't finish that one.",
        needsApproval: "That needs your approval. I've put it on your screen.",
      },
    }),
  ).toStrictEqual(row.expected);
});
