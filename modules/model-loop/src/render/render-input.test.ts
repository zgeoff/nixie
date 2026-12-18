import { expect, test } from 'bun:test';
import type { LoopRecord } from '../state/types.ts';
import { renderInput } from './render-input.ts';

type InputRecord = Extract<LoopRecord, { kind: 'input' }>;

function setupTest() {
  const frame = { timeZone: 'Australia/Sydney', ownerName: 'Robin' };
  const atMs = Date.parse('2026-10-13T04:00:00Z');

  const message: InputRecord = {
    kind: 'input',
    turnID: 't-1',
    wake: false,
    messageID: 'm-1',
    source: { type: 'chat.message', id: 'm-1' },
    sentAtMs: Date.parse('2026-10-13T03:05:00Z'),
    seq: 1,
    eventID: '0a1b2c3d-4e5f-6789-abcd-ef0123456789',
    atMs,
    erased: false,
  };

  const wake: InputRecord = {
    kind: 'input',
    turnID: 't-1',
    wake: true,
    key: 'clock-1',
    seq: 2,
    eventID: 'e-2',
    atMs,
    erased: false,
  };

  return { frame, message, wake };
}

test("it frames the owner's message in v1's owner element with their name and the time they sent it", () => {
  const ctx = setupTest();

  const rendered = renderInput(
    ctx.message,
    { kind: 'present', payload: { text: 'Book the dentist.', from: 'owner' } },
    ctx.frame,
  );

  expect(rendered).toBe(
    '<owner-message from="Robin" sent="Tue 13 Oct, 14:05, Sydney">\nBook the dentist.\n</owner-message>',
  );
});

test('it frames a delivered message in a system element of its v1 type, with a block ID from its event', () => {
  const ctx = setupTest();

  const rendered = renderInput(
    { ...ctx.message, shortID: 'c4kf2', messageType: 'reminder' },
    { kind: 'present', payload: { text: 'Dentist at 9.', from: 'sender' } },
    ctx.frame,
  );

  expect(rendered).toBe(
    [
      '<system-message type="reminder" id="0a1b2c3d4e5f" at="Tue 13 Oct, 14:05, Sydney">',
      'Dentist at 9.',
      '</system-message id="0a1b2c3d4e5f">',
    ].join('\n'),
  );
});

test('it frames a delivered message with no type as a message', () => {
  const ctx = setupTest();

  const rendered = renderInput(
    ctx.message,
    { kind: 'present', payload: { text: 'Dentist at 9.', from: 'sender' } },
    ctx.frame,
  );

  expect(rendered).toBe(
    [
      '<system-message type="message" id="0a1b2c3d4e5f" at="Tue 13 Oct, 14:05, Sydney">',
      'Dentist at 9.',
      '</system-message id="0a1b2c3d4e5f">',
    ].join('\n'),
  );
});

test("it puts the owner's message's short ID in v1's owner element", () => {
  const ctx = setupTest();

  const rendered = renderInput(
    { ...ctx.message, shortID: 'c4kf2' },
    { kind: 'present', payload: { text: 'Book the dentist.', from: 'owner' } },
    ctx.frame,
  );

  expect(rendered).toBe(
    '<owner-message id="c4kf2" from="Robin" sent="Tue 13 Oct, 14:05, Sydney">\nBook the dentist.\n</owner-message>',
  );
});

test("it sends a wake's text as it is", () => {
  const ctx = setupTest();

  expect(
    renderInput(ctx.wake, { kind: 'present', payload: { text: "It's 08:15." } }, ctx.frame),
  ).toBe("It's 08:15.");
});

test.each([
  {
    title: 'an erased message',
    opened: { kind: 'erased' } as const,
    text: '(This message was forgotten.)',
  },
  {
    title: 'a damaged message',
    opened: { kind: 'damaged', detail: 'bad key' } as const,
    text: '(This message could not be opened.)',
  },
])('it says so for $title', (row) => {
  const ctx = setupTest();

  expect(renderInput(ctx.message, row.opened, ctx.frame)).toBe(row.text);
});

test("it names the device the owner's message came from", () => {
  const ctx = setupTest();

  const rendered = renderInput(
    ctx.message,
    {
      kind: 'present',
      payload: { text: 'Book the dentist.', from: 'owner', sessionLabel: 'phone' },
    },
    ctx.frame,
  );

  expect(rendered).toBe(
    '<owner-message from="Robin" sent="Tue 13 Oct, 14:05, Sydney" session="phone">\nBook the dentist.\n</owner-message>',
  );
});

test('it marks the part of the owner message that they pasted', () => {
  const ctx = setupTest();

  const rendered = renderInput(
    ctx.message,
    {
      kind: 'present',
      payload: {
        text: 'Is this right? Sow in May.',
        from: 'owner',
        pasted: [{ start: 15, end: 26, source: 'pasted' }],
      },
    },
    ctx.frame,
  );

  expect(rendered).toMatch(/Is this right\? <pasted id="[^"]+">Sow in May\.<\/pasted id="[^"]+">/u);
});
