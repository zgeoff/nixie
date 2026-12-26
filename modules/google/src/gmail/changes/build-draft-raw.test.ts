import { expect, test } from 'bun:test';
import { buildDraftRaw } from './build-draft-raw.ts';

test('it puts in its own Message-ID and the checked people, and keeps the rest byte by byte', () => {
  const head =
    'Subject: Pears\r\nTO: (eve@x.example ) sam@example.org,\r\n desk@library.example\r\nmessage-id: <old@x>';

  const raw = Buffer.concat([
    Buffer.from(`${head}\r\n\r\nTo: keep\r\n`),
    Buffer.from([0xff, 0xfe]),
  ]);

  const built = buildDraftRaw(raw, {
    messageID: 'one@library.example',
    to: ['sam@example.org', 'desk@library.example'],
    cc: [],
    bcc: ['shelf@library.example'],
  });

  const kept = Buffer.from(built).toString('latin1').split('\r\n\r\n');

  expect(kept).toStrictEqual([
    'Message-ID: <one@library.example>\r\nTo: sam@example.org,\r\n desk@library.example\r\nBcc: shelf@library.example\r\nSubject: Pears',
    'To: keep\r\nÿþ',
  ]);
});
