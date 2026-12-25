import { expect, test } from 'bun:test';
import { parseGmailMessage } from '../../wire/gmail/parse-gmail-message.ts';
import { buildMailFacts } from './build-mail-facts.ts';

function setupTest() {
  return {
    readFacts: (headers: readonly { readonly name: string; readonly value: string }[]) =>
      buildMailFacts(
        parseGmailMessage({
          id: '18c1',
          threadId: 't-1',
          internalDate: '1800000000000',
          payload: { headers },
        }),
      ),
  };
}

test('it reads the people, the subject and the chain of a mail from its headers', () => {
  const ctx = setupTest();

  const facts = ctx.readFacts([
    { name: 'From', value: '=?utf-8?B?w4lsaWU=?= <Elie@Example.org>' },
    { name: 'REPLY-TO', value: 'desk@library.example' },
    { name: 'To', value: '"Plum, Sam" <sam@example.org>, robin@library.example' },
    { name: 'Cc', value: 'Shelf <shelf@library.example>' },
    { name: 'Subject', value: '=?utf-8?Q?Caf=C3=A9_plans?=' },
    { name: 'Message-ID', value: '<c@example.org>' },
    { name: 'In-Reply-To', value: '<b@example.org>' },
    { name: 'References', value: '<a@example.org> <b@example.org>' },
  ]);

  expect(facts).toStrictEqual({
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

test('it keeps the 100 nearest of the mails that a mail answers', () => {
  const ctx = setupTest();
  const ids = Array.from({ length: 150 }, (_, index) => `${String(index)}@example.org`);

  const facts = ctx.readFacts([
    { name: 'References', value: ids.map((id) => `<${id}>`).join(' ') },
  ]);

  expect(facts.references).toStrictEqual(ids.slice(50).toReversed());
});

test.each([
  ['a repeat', 'a@example.org, A@example.org', ['a@example.org']],
  ['a group with no address', 'undisclosed-recipients:;', []],
  [
    'a group with members',
    'Team: Sam <sam@example.org>, kim@example.org;',
    ['sam@example.org', 'kim@example.org'],
  ],
  [
    'a group between two addresses',
    'a@example.org, Team: b@example.org;, c@example.org',
    ['a@example.org', 'b@example.org', 'c@example.org'],
  ],
  [
    'a group member with a comment after it',
    'Team: a@example.org (on call), b@example.org;',
    ['a@example.org', 'b@example.org'],
  ],
  [
    'a comment with a comma, a nested comment and a bracket in it',
    'Sam (plum, (the <boss>)) <sam@example.org>, kim@example.org (a)',
    ['sam@example.org', 'kim@example.org'],
  ],
  [
    'a parenthesis inside a quoted name',
    '"Plum (Sam" <sam@example.org>, kim@example.org',
    ['sam@example.org', 'kim@example.org'],
  ],
  ['nothing', '', []],
])('it reads the bare addresses of %s', (_name, value, addresses) => {
  const ctx = setupTest();

  expect(ctx.readFacts([{ name: 'To', value }]).to).toStrictEqual(addresses);
});

test.each([
  ['plain words', 'Ten pears', 'Ten pears'],
  ['a base64 word', '=?UTF-8?B?WmFobGVuIGbDvHIgUTM=?=', 'Zahlen für Q3'],
  ['two words side by side', '=?UTF-8?B?WmFobGVu?= =?UTF-8?B?IGbDvHI=?=', 'Zahlen für'],
])('it reads a subject of %s', (_name, value, subject) => {
  const ctx = setupTest();

  expect(ctx.readFacts([{ name: 'Subject', value }]).subject).toBe(subject);
});
