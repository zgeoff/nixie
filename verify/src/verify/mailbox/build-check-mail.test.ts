import { expect, test } from 'bun:test';
import { buildCheckMail } from './build-check-mail';

test('it builds a self-addressed mail whose subject marks it as a verify check', () => {
  const mail = buildCheckMail('box@mail.example.org', 'c1', Date.UTC(2027, 2, 9, 4, 30));

  expect(mail).toStrictEqual({
    messageID: 'verify-check-c1@mail.example.org',
    subject: '[nixie verify check] mailbox round trip c1',
    raw: [
      'Message-ID: <verify-check-c1@mail.example.org>',
      'Date: Tue, 09 Mar 2027 04:30:00 GMT',
      'From: box@mail.example.org',
      'To: box@mail.example.org',
      'Subject: [nixie verify check] mailbox round trip c1',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'This mail is a check that nixie can send from its mailbox and read it back. It needs no answer.',
      '',
    ].join('\r\n'),
  });
});
