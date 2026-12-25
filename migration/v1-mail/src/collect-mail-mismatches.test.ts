import { expect, test } from 'bun:test';
import { collectMailMismatches } from './collect-mail-mismatches.ts';

test('it finds nothing in a mail that is staged as v1 gives it', () => {
  const mismatches = collectMailMismatches({
    mail: { shortID: 'bb2' },
    wanted: [
      {
        eventID: 'e-1',
        atMs: 1000,
        actorID: 'system',
        kind: 'mail.received',
        subject: { type: 'mail.mail', id: 'm-1' },
        shortID: 'bb2',
        clear: { hostID: 'h-1' },
        content: { kind: 'present', payload: { subject: 'Seeds' } },
      },
    ],
    contents: [new Uint8Array([1]), null],
    staged: {
      events: [
        {
          kind: 'mail.received',
          actorID: 'system',
          shortID: 'bb2',
          atMs: 1000,
          clear: { hostID: 'h-1' },
          payload: { subject: 'Seeds' },
        },
      ],
      files: [{ fileID: 'f-1', bytes: new Uint8Array([1]) }, null],
    },
  });

  expect(mismatches).toStrictEqual([]);
});

test('it names a mail by its short ID alone when its words and its attachments differ', () => {
  const mismatches = collectMailMismatches({
    mail: { shortID: 'bb2' },
    wanted: [
      {
        eventID: 'e-1',
        atMs: 1000,
        actorID: 'system',
        kind: 'mail.received',
        subject: { type: 'mail.mail', id: 'm-1' },
        shortID: 'bb2',
        clear: { hostID: 'h-1' },
        content: { kind: 'present', payload: { subject: 'Seeds' } },
      },
    ],
    contents: [new Uint8Array([1])],
    staged: {
      events: [
        {
          kind: 'mail.received',
          actorID: 'system',
          shortID: 'bb2',
          atMs: 1000,
          clear: { hostID: 'h-1' },
          payload: { subject: 'Plants' },
        },
      ],
      files: [null],
    },
  });

  expect(mismatches).toStrictEqual([
    { what: 'mail bb2', detail: 'its staged events are not the ones that v1 gives' },
    { what: 'mail bb2', detail: 'its attachments differ from the ones v1 kept' },
  ]);
});
