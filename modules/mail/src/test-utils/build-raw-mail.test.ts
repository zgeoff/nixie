import { expect, test } from 'bun:test';
import { parseMail } from '../parse/parse-mail.ts';
import { buildRawMail } from './build-raw-mail.ts';

test('it writes a mail that nixie reads back', () => {
  const parsed = parseMail(
    buildRawMail({
      inReplyTo: 'asked@mail.example',
      text: 'See you there.',
      html: '<p>Hi</p>',
      attachments: [{ name: 'beds.csv', words: 'beans,4' }],
    }),
  );

  expect(parsed).toStrictEqual({
    messageID: 'first@example.org',
    references: ['asked@mail.example'],
    from: 'sam@example.org',
    to: ['nixie@mail.example'],
    cc: [],
    subject: 'Saturday at 10',
    text: 'See you there.',
    html: '<p>Hi</p>',
    isCut: false,
    attachments: [
      {
        name: 'beds.csv',
        mediaType: 'text/csv',
        content: new Uint8Array(new TextEncoder().encode('beans,4')),
      },
    ],
  });
});
