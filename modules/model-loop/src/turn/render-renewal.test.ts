import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { renderRenewal } from './render-renewal.ts';

function setupTest() {
  const record: LoopRecord = {
    kind: 'renewed',
    reason: 'forget',
    afterMessageID: null,
    sources: [],
    untracedSummaries: 0,
    seq: 1,
    eventID: 'e-1',
    atMs: 1,
    erased: false,
  };

  return { record };
}

test('it renders each message with who sent it, and names a sender as outside the owner', () => {
  const ctx = setupTest();

  const rendered = renderRenewal(ctx.record, {
    kind: 'present',
    payload: {
      messages: [
        { from: 'owner', atMs: 0, text: 'Book the dentist.' },
        { from: 'assistant', atMs: 1000, text: 'Booked for Tuesday.' },
        { from: 'sender', sender: 'reminders', atMs: 2000, text: 'Dentist at 9.' },
      ],
    },
  });

  expect(rendered).toBe(
    [
      'nixie cleared your transcript after something was forgotten, so your earlier tool calls and their results are gone. Check again before you rely on one. These are the recent messages of this thread, oldest first:',
      '[The owner, 1970-01-01T00:00:00.000Z]\nBook the dentist.',
      '[You, 1970-01-01T00:00:01.000Z]\nBooked for Tuesday.',
      '[Delivered by reminders, 1970-01-01T00:00:02.000Z]\nDentist at 9.',
    ].join('\n\n'),
  );
});

test('it renders nothing for an erased renewal', () => {
  const ctx = setupTest();

  expect(renderRenewal(ctx.record, { kind: 'erased' })).toBeNull();
});
