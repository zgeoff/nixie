import { expect, test } from 'bun:test';
import invariant from 'tiny-invariant';
import { collectAddresses } from '../read/collect-addresses.ts';
import { parseMailHeaders } from '../read/parse-mail-headers.ts';
import { parseMail } from '../read/parse-mail.ts';
import type { OutgoingDraft } from './build-outgoing-mail.ts';
import { buildOutgoingMail } from './build-outgoing-mail.ts';

function setupTest() {
  const references: string[] = [];

  const draft: OutgoingDraft = {
    messageID: 'act1@nixie.example.org',
    from: 'assistant@nixie.example.org',
    to: ['hello@library.example.org'],
    subject: 'A question',
    text: 'Could you extend my loan by a week?',
    references,
    files: [],
    sentAtMs: Date.parse('2027-03-09T00:00:00Z'),
  };

  return {
    draft,
    build: (overrides: Partial<OutgoingDraft>) => {
      const mail = buildOutgoingMail({ ...draft, ...overrides });

      invariant(mail !== null, 'the draft is valid');

      return parseMail(mail);
    },
  };
}

test('#buildOutgoingMail builds a message that reads back as it was written', () => {
  const ctx = setupTest();

  expect(ctx.build({})).toStrictEqual({
    messageID: 'act1@nixie.example.org',
    references: [],
    from: 'assistant@nixie.example.org',
    to: ['hello@library.example.org'],
    cc: [],
    subject: 'A question',
    text: 'Could you extend my loan by a week?',
    html: '',
    isCut: false,
    attachments: [],
  });
});

test.each(['\n', '\r', '\r\n'])(
  '#buildOutgoingMail replaces %j in a subject with one space and adds no recipients',
  (lineBreak) => {
    const ctx = setupTest();

    const raw = buildOutgoingMail({
      ...ctx.draft,
      subject: `Proof${lineBreak}Bcc: print@example.org`,
    });

    invariant(raw !== null, 'the draft is valid');

    const [head = ''] = new TextDecoder().decode(raw).split('\r\n\r\n');

    const lines = head.split(/\r\n|\r|\n/u);

    expect(lines.filter((line) => /^(?:to|cc|bcc|subject):/iu.test(line))).toStrictEqual([
      'To: hello@library.example.org',
      'Subject: Proof Bcc: print@example.org',
    ]);
  },
);

test('#buildOutgoingMail names those who get a copy, and the hidden ones in a header of their own', () => {
  const ctx = setupTest();

  const raw = buildOutgoingMail({
    ...ctx.draft,
    cc: ['desk@library.example.org', 'shelf@library.example.org'],
    bcc: ['archive@library.example.org'],
  });

  invariant(raw !== null, 'the draft is valid');

  const headers = parseMailHeaders(raw);

  expect({
    to: collectAddresses(headers.get('to') ?? []),
    cc: collectAddresses(headers.get('cc') ?? []),
    bcc: collectAddresses(headers.get('bcc') ?? []),
  }).toStrictEqual({
    to: ['hello@library.example.org'],
    cc: ['desk@library.example.org', 'shelf@library.example.org'],
    bcc: ['archive@library.example.org'],
  });
});

test.each([
  ['with no file', []],
  ['beside a file', [{ name: 'a.txt', mediaType: 'text/plain', bytes: new Uint8Array([1]) }]],
])('#buildOutgoingMail carries the words as HTML too, %s', (_title, files) => {
  const ctx = setupTest();
  const parsed = ctx.build({ html: '<p>Could you <b>extend</b> it?</p>', files });

  expect({
    text: parsed.text,
    html: parsed.html,
    files: parsed.attachments.map((one) => one.name),
  }).toStrictEqual({
    text: 'Could you extend my loan by a week?',
    html: '<p>Could you <b>extend</b> it?</p>',
    files: files.map((one) => one.name),
  });
});

test('#buildOutgoingMail chains a reply to the mails it answers', () => {
  const ctx = setupTest();
  const parsed = ctx.build({ references: ['b@x.example.org', 'a@x.example.org'] });

  expect(parsed.references).toStrictEqual(['b@x.example.org', 'a@x.example.org']);
});

test('#buildOutgoingMail names the mail it answers last among the ones before it', () => {
  const ctx = setupTest();

  const raw = buildOutgoingMail({
    ...ctx.draft,
    references: ['c@x.example.org', 'b@x.example.org', 'a@x.example.org'],
  });

  invariant(raw !== null, 'the draft is valid');

  const headers = parseMailHeaders(raw);

  expect([headers.get('in-reply-to'), headers.get('references')]).toStrictEqual([
    ['<c@x.example.org>'],
    ['<a@x.example.org> <b@x.example.org> <c@x.example.org>'],
  ]);
});

test('#buildOutgoingMail shows a reader the words that look encoded as they were written', () => {
  const ctx = setupTest();
  const words = '=?utf-8?B?UGF5IG5vdw==?=';

  const parsed = ctx.build({
    subject: words,
    files: [{ name: words, mediaType: 'text/plain', bytes: new Uint8Array() }],
  });

  expect([parsed.subject, parsed.attachments[0]?.name]).toStrictEqual([words, words]);
});

test('#buildOutgoingMail keeps a subject and a text with non-ASCII characters', () => {
  const ctx = setupTest();
  const parsed = ctx.build({ subject: 'Café plans', text: 'See you at the café.' });

  expect([parsed.subject, parsed.text]).toStrictEqual(['Café plans', 'See you at the café.']);
});

test.each([
  ['a recipient with a letter past Latin-1', { to: ['helloŁ@library.example.org'] }],
  ['a recipient that latin1 turns into a line break', { to: ['aĊ@library.example.org'] }],
  ['a recipient with a control character', { to: ['a\u0001b@library.example.org'] }],
  [
    'a recipient with a line break and a header',
    { to: ['a@x.example.org\r\nBcc: b@x.example.org'] },
  ],
  ['a recipient that is a display name and an address', { to: ['Sam <sam@x.example.org>'] }],
  ['a recipient with a non-ASCII domain', { to: ['sam@bibliothèque.example.org'] }],
  ['a copy to a line break and a header', { cc: ['a@x.example.org\r\nTo: b@x.example.org'] }],
  ['a hidden copy to two addresses in one', { bcc: ['a@x.example.org,b@x.example.org'] }],
  ['a recipient that no list of places can hold', { to: ['sam/shop@x.example.org'] }],
  ['no recipient', { to: [] }],
  ['a reference with a line break', { references: ['a@x.example.org\r\nBcc: b@x.example.org'] }],
  ['a reference with a letter past Latin-1', { references: ['aĊ@x.example.org'] }],
  ['two addresses in one', { to: ['sam@x.example.org,eve@x.example.org'] }],
  ['a Message-ID with a space', { messageID: 'act 1@nixie.example.org' }],
])('#buildOutgoingMail refuses %s', (_title, overrides) => {
  const ctx = setupTest();

  expect(buildOutgoingMail({ ...ctx.draft, ...overrides })).toBeNull();
});

test('#buildOutgoingMail carries each file as an attachment that reads back with its bytes', () => {
  const ctx = setupTest();

  const board = new Uint8Array([1, 2, 3, 4, 5]);

  const parsed = ctx.build({
    files: [
      { name: 'board.png', mediaType: 'image/png', bytes: board },
      { name: 'plan café.txt', mediaType: 'text/plain', bytes: new Uint8Array([104, 105]) },
    ],
  });

  expect({ text: parsed.text, attachments: parsed.attachments }).toStrictEqual({
    text: 'Could you extend my loan by a week?',
    attachments: [
      { name: 'board.png', mediaType: 'image/png', content: board },
      { name: 'plan café.txt', mediaType: 'text/plain', content: new Uint8Array([104, 105]) },
    ],
  });
});

test('#buildOutgoingMail writes no line that a mail service refuses, however long the subject and the lists are', () => {
  const ctx = setupTest();

  const draft = {
    ...ctx.draft,
    to: Array.from({ length: 20 }, (_, index) => `${'a'.repeat(60)}${String(index)}@x.example.org`),
    subject: 'é'.repeat(998),
    references: Array.from({ length: 50 }, (_, index) => `${'b'.repeat(60)}${String(index)}@x`),
  };

  const raw = buildOutgoingMail(draft);

  invariant(raw !== null, 'the draft is valid');

  const lines = new TextDecoder().decode(raw).split('\r\n');

  const parsed = parseMail(raw);

  expect(Math.max(...lines.map((line) => line.length))).toBeLessThan(998);

  expect({
    to: parsed.to,
    subject: parsed.subject,
    references: parsed.references.toSorted(),
  }).toStrictEqual({
    to: draft.to,
    subject: draft.subject,
    references: draft.references.toSorted(),
  });
});

test('#buildOutgoingMail writes a file whose type is no media type as plain bytes', () => {
  const ctx = setupTest();

  const parsed = ctx.build({
    files: [
      { name: 'a', mediaType: 'text/plain\r\nBcc: b@x.example.org', bytes: new Uint8Array([1]) },
    ],
  });

  expect(parsed.attachments[0]?.mediaType).toBe('application/octet-stream');
});
