import { expect, test } from 'bun:test';
import { pickCallStep } from './pick-call-step.ts';

test.each([
  ['stands as the call was made for', 'here-one', null, true],
  ['stands as the call was made for, whatever the form says', 'here-one', null, false],
  ['stands as the user approved it since', 'here-two', 'here-two', true],
] as const)('it sends a call to a tool that %s', (_name, current, approved, isFitting) => {
  expect(
    pickCallStep({ tool: 'garden.dig', made: 'here-one', approved, current, isFitting }),
  ).toStrictEqual({ kind: 'send' });
});

test.each([
  ['changed', null],
  ['changed again after a yes', 'here-three'],
] as const)('it asks about a tool that %s', (_name, approved) => {
  expect(
    pickCallStep({
      tool: 'garden.dig',
      made: 'here-one',
      approved,
      current: 'here-two',
      isFitting: true,
    }),
  ).toStrictEqual({
    kind: 'ask',
    sentence: 'garden.dig changed after this call was made. Run it as it is now?',
  });
});

test.each([
  ['is gone', null, true, 'garden.dig is gone, so nixie sent nothing'],
  [
    'is at another address',
    'there-one',
    true,
    'the server of garden.dig is at another address since this call was made, so nixie sent nothing',
  ],
  [
    'takes other input',
    'here-two',
    false,
    'garden.dig changed after this call was made and takes other input now, so nixie sent nothing',
  ],
] as const)('it refuses a call to a tool that %s', (_name, current, isFitting, reason) => {
  expect(
    pickCallStep({ tool: 'garden.dig', made: 'here-one', approved: null, current, isFitting }),
  ).toStrictEqual({ kind: 'refuse', reason });
});
