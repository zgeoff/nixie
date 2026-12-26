import { expect, test } from 'bun:test';
import { formatWorkStanding } from './format-work-standing.ts';

test.each([
  { how: 'started', standing: 'open', text: 'runs outside nixie, which started it' },
  {
    how: 'started',
    standing: 'let-go',
    text: 'let go, and may still run outside nixie, which started it',
  },
  { how: 'started', standing: 'ended', text: 'ran outside nixie, which started it' },
  {
    how: 'started',
    standing: 'unsure',
    text: 'may run outside nixie, which never learned whether it started',
  },
  {
    how: 'joined',
    standing: 'open',
    text: 'runs outside nixie, which follows it and did not start it',
  },
  {
    how: 'joined',
    standing: 'let-go',
    text: 'let go, and may still run outside nixie, which did not start it',
  },
  {
    how: 'joined',
    standing: 'ended',
    text: 'ended · ran outside nixie, which did not start it',
  },
] as const)('it says of work that is $how and $standing: $text', (row) => {
  expect(formatWorkStanding(row)).toBe(row.text);
});
