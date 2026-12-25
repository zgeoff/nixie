import { expect, test } from 'bun:test';
import { buildMockQuestion } from '../test-utils/build-mock-question.ts';
import { isTapWait } from './is-tap-wait.ts';

function setupTest() {
  const asked = buildMockQuestion({
    reason: {
      kind: 'ruling',
      reason: { text: 'It opens with a passkey.', credits: [] },
      sendID: 'send-1',
    },
    choices: [
      { choice: 'approve', label: 'Answer', takesEdits: true },
      { choice: 'reject', label: 'Reject' },
    ],
    description: {
      kind: 'drawn',
      value: { sentence: 'It opens with a passkey.', fields: [] },
      version: 'send-1/1',
    },
  });

  return { asked };
}

test('it finds an attempt that asked with nothing to fill in', () => {
  const ctx = setupTest();

  expect(isTapWait(ctx.asked)).toBeTrue();
});

test('it leaves out an attempt that asked for words', () => {
  const ctx = setupTest();

  expect(
    isTapWait({
      ...ctx.asked,
      description: {
        kind: 'drawn',
        value: { sentence: 'Which bed?', fields: [{ label: 'Bed', value: '' }] },
        version: 'send-1/1',
      },
    }),
  ).toBeFalse();
});

test('it leaves out an attempt that a rule asked about', () => {
  const ctx = setupTest();

  expect(
    isTapWait({ ...ctx.asked, choices: [{ choice: 'approve', label: 'Approve' }] }),
  ).toBeFalse();
});

test('it leaves out an action that was never approved', () => {
  const ctx = setupTest();

  expect(isTapWait({ ...ctx.asked, reason: buildMockQuestion().reason })).toBeFalse();
});
