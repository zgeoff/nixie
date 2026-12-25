import { expect, test } from 'bun:test';
import { parseGmailMessage } from '../../wire/gmail/parse-gmail-message.ts';
import { buildMailFacts } from './build-mail-facts.ts';

test('it reads the people, the subject and the chain of a mail from its headers', () => {
  const message = parseGmailMessage({
    id: '18c1',
    threadId: 't-1',
    internalDate: '1800000000000',
    payload: {
      headers: [
        { name: 'From', value: '=?utf-8?B?w4lsaWU=?= <Elie@Example.org>' },
        { name: 'REPLY-TO', value: 'desk@library.example' },
        { name: 'To', value: '"Plum, Sam" <sam@example.org>, robin@library.example' },
        { name: 'Cc', value: 'Shelf <shelf@library.example>' },
        { name: 'Subject', value: '=?utf-8?Q?Caf=C3=A9_plans?=' },
        { name: 'Message-ID', value: '<c@example.org>' },
        { name: 'In-Reply-To', value: '<b@example.org>' },
        { name: 'References', value: '<a@example.org> <b@example.org>' },
      ],
    },
  });

  expect(buildMailFacts(message)).toStrictEqual({
    threadGoogleID: 't-1',
    headerID: 'c@example.org',
    references: ['b@example.org', 'a@example.org'],
    from: 'Élie <Elie@Example.org>',
    fromAddress: 'elie@example.org',
    replyTo: ['desk@library.example'],
    to: ['sam@example.org', 'robin@library.example'],
    cc: ['shelf@library.example'],
    subject: 'Café plans',
    atMs: 1_800_000_000_000,
  });
});
