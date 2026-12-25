import { expect, test } from 'bun:test';
import { formatCallEnd } from './format-call-end.ts';

test.each([
  { endedBy: 'you', text: 'You hung up.' },
  { endedBy: 'nixie', text: 'nixie ended the call.' },
  { endedBy: 'allowance', text: 'The call allowance ran out.' },
  { endedBy: 'dropped', text: 'The connection dropped.' },
  { endedBy: 'missed', text: 'The call went unanswered.' },
  { endedBy: 'declined', text: 'The call was declined.' },
  { endedBy: null, text: 'The call ended.' },
] as const)('it says "$text" when $endedBy ended the call', (row) => {
  expect(formatCallEnd(row.endedBy)).toBe(row.text);
});
