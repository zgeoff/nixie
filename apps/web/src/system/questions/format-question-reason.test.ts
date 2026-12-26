import { expect, test } from 'bun:test';
import { formatQuestionReason } from './format-question-reason.ts';

test.each([
  ['watering waits for the owner', 'watering waits for the owner.'],
  ['It opens with a passkey.', 'It opens with a passkey.'],
  ['Run it as it is now?', 'Run it as it is now?'],
  ['', 'A rule asks you first.'],
])('it gives the reason of a rule that said %p', (text, expected) => {
  expect(
    formatQuestionReason({ kind: 'ruling', reason: { text, credits: [] }, sendID: null }),
  ).toBe(expected);
});

test.each([
  [1, 'after 1 try'],
  [3, 'after 3 tries'],
])('it says a send is unknown, never sent, after %p tries', (attempts, expected) => {
  expect(
    formatQuestionReason({
      kind: 'unknown-send',
      sendID: 'send-1',
      attempts,
      why: 'probe-unknown',
      probes: [],
    }),
  ).toBe(
    `Whether this went through is unknown ${expected}: nixie checked, and could not tell. Check before you send it again.`,
  );
});

test.each([
  ['unknown-streak', 'nixie got no answer several times in a row'],
  ['no-retry', 'nixie got no answer, and sending it again could do it twice'],
  ['key-expired', 'the service no longer remembers the first try, so another could do it twice'],
  ['retries-exhausted', 'nixie ran out of tries'],
  ['intent-missing', 'nixie can no longer read what it sent'],
  ['attempt-closed', 'the question about the last try closed with no answer'],
  ['operation-gone', 'nixie no longer has what sent it'],
  ['refused', 'one try got no answer, and a later one was refused'],
  ['restored', 'nixie came back from a copy, which may not know of every try'],
] as const)('it says why nixie gave up on a send as %s', (why, expected) => {
  expect(
    formatQuestionReason({
      kind: 'unknown-send',
      sendID: 'send-1',
      attempts: 1,
      why,
      probes: [],
    }),
  ).toContain(`after 1 try: ${expected}.`);
});
