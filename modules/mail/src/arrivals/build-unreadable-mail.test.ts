import { expect, test } from 'bun:test';
import { buildUnreadableMail } from './build-unreadable-mail.ts';

test('it keeps the sender, the subject and the Message-ID of a mail, and none of its words or files', () => {
  const raw = [
    'Message-ID: <a1@mail.example>',
    'From: Sam <sam@example.org>',
    'To: nixie@mail.example',
    'Subject: Für Samstag',
    'Content-Type: multipart/mixed; boundary="b1"',
    '',
    '--b1',
    'Content-Type: text/csv; name="beans.csv"',
    '',
    'beans',
    '--b1--',
  ].join('\r\n');

  expect(buildUnreadableMail(Buffer.from(raw))).toStrictEqual({
    messageID: 'a1@mail.example',
    references: [],
    from: 'sam@example.org',
    to: [],
    cc: [],
    subject: 'Für Samstag',
    text: 'nixie could not read this message, so only its sender and subject are shown.',
    html: '',
    isCut: false,
    attachments: [],
  });
});

test('it keeps what it can of a mail that has no headers', () => {
  const kept = buildUnreadableMail(new Uint8Array([0, 255, 13, 10, 200]));

  expect({ from: kept.from, subject: kept.subject }).toStrictEqual({ from: '', subject: '' });
});
