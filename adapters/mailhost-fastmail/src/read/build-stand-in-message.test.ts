import { expect, test } from 'bun:test';
import { buildStandInMessage } from './build-stand-in-message.ts';

test('it builds a message that keeps the sender, the subject and the Message-ID', () => {
  const raw = buildStandInMessage({
    messageID: 'a@x.example.org',
    from: 'sender@x.example.org',
    subject: 'Photos',
    receivedAt: '2027-03-09T00:00:01Z',
    size: 40 * 1024 * 1024,
  });

  expect(new TextDecoder().decode(raw)).toBe(
    [
      'Message-ID: <a@x.example.org>',
      'From: sender@x.example.org',
      'Date: Tue, 09 Mar 2027 00:00:01 GMT',
      'Subject: Photos',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'This message is 40 MiB, which is too large for nixie to read, so only its sender and subject are shown.',
      '',
    ].join('\r\n'),
  );
});

test('it keeps a line break of the subject out of the headers', () => {
  const raw = buildStandInMessage({
    messageID: null,
    from: null,
    subject: 'One\r\nBcc: other@x.example.org',
    receivedAt: '2027-03-09T00:00:01Z',
    size: 31 * 1024 * 1024,
  });

  expect(new TextDecoder().decode(raw)).toContain('Subject: One Bcc: other@x.example.org\r\n');
});
