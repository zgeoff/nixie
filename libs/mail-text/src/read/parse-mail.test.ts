import { expect, test } from 'bun:test';
import { parseMail } from './parse-mail.ts';

function setupTest() {
  return {
    buildRaw: (lines: readonly string[]) => Buffer.from(lines.join('\r\n'), 'utf8'),
  };
}

test('#parseMail reads the headers and the text of a plain mail', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'Message-ID: <abc123@library.example.org>',
      'From: The Library <Hello@Library.example.org>',
      'To: assistant@nixie.example.org',
      'Cc: Pat <pat@home.example.org>, lee@home.example.org',
      'Subject: Your sign-in code',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Your code is 482913.',
    ]),
  );

  expect(parsed).toStrictEqual({
    messageID: 'abc123@library.example.org',
    references: [],
    from: 'hello@library.example.org',
    to: ['assistant@nixie.example.org'],
    cc: ['pat@home.example.org', 'lee@home.example.org'],
    subject: 'Your sign-in code',
    text: 'Your code is 482913.',
    html: '',
    isCut: false,
    attachments: [],
  });
});

test('#parseMail lists the IDs that a reply answers, nearest first', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'Message-ID: <d@x.example.org>',
      'From: a@x.example.org',
      'In-Reply-To: <c@x.example.org>',
      'References: <a@x.example.org> <b@x.example.org> <c@x.example.org>',
      'Subject: Re: lunch',
      '',
      'Yes.',
    ]),
  );

  expect(parsed.references).toStrictEqual([
    'c@x.example.org',
    'b@x.example.org',
    'a@x.example.org',
  ]);
});

test('#parseMail keeps the 100 nearest of the IDs that a reply answers', () => {
  const ctx = setupTest();
  const ids = Array.from({ length: 150 }, (_, index) => `${String(index)}@x.example.org`);

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      `References: ${ids.map((id) => `<${id}>`).join(' ')}`,
      '',
      'Yes.',
    ]),
  );

  expect(parsed.references).toStrictEqual(ids.slice(50).toReversed());
});

test('#parseMail reads a mail that repeats one header 60,000 times', () => {
  const ctx = setupTest();
  const repeated = Array.from({ length: 60_000 }, () => 'X-Note: a');
  const parsed = parseMail(ctx.buildRaw(['From: a@x.example.org', ...repeated, '', 'Hello.']));

  expect({ from: parsed.from, text: parsed.text }).toStrictEqual({
    from: 'a@x.example.org',
    text: 'Hello.',
  });
});

test('#parseMail decodes an encoded subject', () => {
  const ctx = setupTest();
  const encoded = Buffer.from('Your café receipt', 'utf8').toString('base64');

  const parsed = parseMail(
    ctx.buildRaw(['From: a@x.example.org', `Subject: =?utf-8?B?${encoded}?=`, '', 'Thanks.']),
  );

  expect(parsed.subject).toBe('Your café receipt');
});

test.each([
  ['base64', 'Content-Transfer-Encoding: base64', Buffer.from('Reset: 4821').toString('base64')],
  ['quoted-printable', 'Content-Transfer-Encoding: quoted-printable', 'Reset=3A =\r\n4821'],
])('#parseMail decodes a %s body', (_name, header, body) => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw(['From: a@x.example.org', 'Subject: Reset', header, '', body]),
  );

  expect(parsed.text).toBe('Reset: 4821');
});

test('#parseMail prefers the plain part of a multipart mail and lists its attachments', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Board',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      '--b1',
      'Content-Type: multipart/alternative; boundary="b2"',
      '',
      '--b2',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'See the board.',
      '--b2',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>See the <b>board</b>.</p>',
      '--b2--',
      '--b1',
      'Content-Type: image/png; name="board.png"',
      'Content-Disposition: attachment; filename="board.png"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from('not really a picture').toString('base64'),
      '--b1--',
    ]),
  );

  expect([parsed.text, parsed.attachments]).toStrictEqual([
    'See the board.',
    [
      {
        name: 'board.png',
        mediaType: 'image/png',
        content: new Uint8Array(Buffer.from('not really a picture')),
      },
    ],
  ]);
});

test.each([
  ['nothing after the closing boundary', ['--b1--', '']],
  ['text after the closing boundary', ['--b1--', 'Sent from my phone.']],
])('#parseMail keeps the HTML part of a multipart mail with %s', (_name, ending) => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Reset your password',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>',
      ...ending,
    ]),
  );

  expect([parsed.text, parsed.html]).toStrictEqual([
    '',
    '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>',
  ]);
});

test('#parseMail keeps the HTML of a part when the plain part has no text', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Reset your password',
      'Content-Type: multipart/alternative; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain; charset=utf-8',
      '',
      '',
      '--b1',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Your code is <b>482913</b>.</p>',
      '--b1--',
    ]),
  );

  expect([parsed.text, parsed.html]).toStrictEqual(['', '<p>Your code is <b>482913</b>.</p>']);
});

test('#parseMail keeps the HTML of an HTML mail as it came, for the sandbox to read', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Reset your password',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>',
      '<style>p { color: red }</style>',
    ]),
  );

  expect([parsed.text, parsed.html]).toStrictEqual([
    '',
    '<p>Tap <a href="https://library.example.org/reset?token=t0k3n">Reset password</a>.</p>\r\n<style>p { color: red }</style>',
  ]);
});

test('#parseMail keeps the HTML beside the plain text of a mail that has both', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Board',
      'Content-Type: multipart/alternative; boundary="b2"',
      '',
      '--b2',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'See the board.',
      '--b2',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>See the <b>board</b>.</p>',
      '--b2--',
    ]),
  );

  expect([parsed.text, parsed.html]).toStrictEqual([
    'See the board.',
    '<p>See the <b>board</b>.</p>',
  ]);
});

test('#parseMail returns the bytes of each attachment beside its name', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Board',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain',
      '',
      'See the board.',
      '--b1',
      'Content-Disposition: attachment; filename="../board.png"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from([1, 2, 3]).toString('base64'),
      '--b1--',
    ]),
  );

  expect(parsed.attachments).toStrictEqual([
    {
      name: 'board.png',
      mediaType: 'application/octet-stream',
      content: new Uint8Array([1, 2, 3]),
    },
  ]);
});

test('#parseMail reads a mail with no Message-ID header as one with none', () => {
  const ctx = setupTest();
  const parsed = parseMail(ctx.buildRaw(['From: a@x.example.org', 'Subject: Hi', '', 'Hello.']));

  expect(parsed.messageID).toBeNull();
});

test.each([
  [
    'a quoted display name that holds an address',
    '"Support support@example.com" <billing@example.net>',
  ],
  [
    'an unquoted display name that holds an address',
    'Support support@example.com <billing@example.net>',
  ],
  [
    'a quoted display name with a comma and an address',
    '"Team, support@example.com" <billing@example.net>',
  ],
])('#parseMail takes the angle-bracket address from %s', (_name, from) => {
  const ctx = setupTest();
  const parsed = parseMail(ctx.buildRaw([`From: ${from}`, 'Subject: Hi', '', 'Hello.']));

  expect(parsed.from).toBe('billing@example.net');
});

test('#parseMail reads the name of an attachment that holds a semicolon or an extended name', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Subject: Receipts',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain',
      '',
      'Receipts.',
      '--b1',
      'Content-Disposition: attachment; filename="receipt;nov.pdf"',
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from([1]).toString('base64'),
      '--b1',
      "Content-Disposition: attachment; filename*=UTF-8''caf%C3%A9.pdf",
      'Content-Transfer-Encoding: base64',
      '',
      Buffer.from([1, 2]).toString('base64'),
      '--b1--',
    ]),
  );

  expect(parsed.attachments.map((attachment) => attachment.name)).toStrictEqual([
    'receipt;nov.pdf',
    'café.pdf',
  ]);
});

test('#parseMail leaves out parts that nest deeper than any mail needs', () => {
  const ctx = setupTest();

  const nested = Array.from({ length: 5000 }, (_, depth) => [
    `Content-Type: multipart/mixed; boundary="b${String(depth)}"`,
    '',
    `--b${String(depth)}`,
  ]).flat();

  const parsed = parseMail(
    ctx.buildRaw(['From: a@x.example.org', 'Subject: Deep', ...nested, '', 'Hidden.']),
  );

  expect({ from: parsed.from, text: parsed.text }).toStrictEqual({
    from: 'a@x.example.org',
    text: '',
  });
});

test('#parseMail reads a mail whose part names a boundary longer than any mail needs', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain',
      '',
      'See the board.',
      '--b1',
      `Content-Type: multipart/mixed; boundary="${'b'.repeat(71)}"`,
      '',
      'Hidden.',
      '--b1--',
    ]),
  );

  expect(parsed.text).toBe('See the board.');
});

test('#parseMail counts the parts of every level together, up to 1,000', () => {
  const ctx = setupTest();

  const levels = Array.from({ length: 3 }, (_level, depth) => [
    `Content-Type: multipart/mixed; boundary="b${String(depth)}"`,
    '',
    ...Array.from({ length: 600 }, () => [
      `--b${String(depth)}`,
      'Content-Type: text/csv',
      '',
      'beans',
    ]).flat(),
    `--b${String(depth)}`,
  ]).flat();

  const parsed = parseMail(ctx.buildRaw(['From: a@x.example.org', ...levels, '', 'Hidden.']));

  // One of the 1,000 is the second level itself.
  expect({ attachments: parsed.attachments.length, isCut: parsed.isCut }).toStrictEqual({
    attachments: 999,
    isCut: true,
  });
});

test('#parseMail leaves out the parts after the first 1,000, and says so', () => {
  const ctx = setupTest();

  const parts = Array.from({ length: 1001 }, (_, index) => [
    '--b1',
    'Content-Type: text/csv',
    `Content-Disposition: attachment; filename="${String(index)}.csv"`,
    '',
    'beans',
  ]).flat();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Content-Type: multipart/mixed; boundary="b1"',
      '',
      ...parts,
      '--b1--',
    ]),
  );

  expect({
    attachments: parsed.attachments.length,
    last: parsed.attachments.at(-1)?.name,
    isCut: parsed.isCut,
  }).toStrictEqual({ attachments: 1000, last: '999.csv', isCut: true });
});

test('#parseMail reads no more of a sender line than an address needs', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([`From: ${'a'.repeat(200_000)}`, 'Subject: Long', '', 'Hello.']),
  );

  expect({ from: parsed.from, text: parsed.text }).toStrictEqual({ from: '', text: 'Hello.' });
});

test('#parseMail reads the address after a quote that never ends', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([String.raw`From: "Sam \" Plum <sam@x.example.org>`, '', 'Hello.']),
  );

  expect(parsed.from).toBe('sam@x.example.org');
});

test('#parseMail lists a part that is no words, though it has no name', () => {
  const ctx = setupTest();

  const parsed = parseMail(
    ctx.buildRaw([
      'From: a@x.example.org',
      'Content-Type: multipart/related; boundary="b1"',
      '',
      '--b1',
      'Content-Type: text/plain',
      '',
      'See the board.',
      '--b1',
      'Content-Type: image/png',
      'Content-Disposition: inline',
      '',
      'board',
      '--b1--',
    ]),
  );

  expect([parsed.text, parsed.attachments]).toStrictEqual([
    'See the board.',
    [
      {
        name: 'attachment',
        mediaType: 'image/png',
        content: new Uint8Array(Buffer.from('board')),
      },
    ],
  ]);
});

test('#parseMail keeps the start of a subject that is too long, and says so', () => {
  const ctx = setupTest();
  const parsed = parseMail(ctx.buildRaw([`Subject: ${'x'.repeat(1001)}`, '', 'Hello.']));

  expect({ length: parsed.subject.length, isCut: parsed.isCut }).toStrictEqual({
    length: 1000,
    isCut: true,
  });
});

test('#parseMail keeps the start of a text that is too long, and says so', () => {
  const ctx = setupTest();
  const parsed = parseMail(ctx.buildRaw(['From: a@x.example.org', '', 'x'.repeat(1_000_001)]));

  expect({ length: parsed.text.length, isCut: parsed.isCut }).toStrictEqual({
    length: 1_000_000,
    isCut: true,
  });
});
