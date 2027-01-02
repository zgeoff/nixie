import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();

  await host.connect(
    { subject: '1001', address: 'robin@library.example' },
    { leftOut: ['calendar', 'calendar-list', 'drive'] },
  );

  const mailbox = host.google.gmail.open('robin@library.example');
  const message = z.object({ messageID: z.string() });
  const found = z.object({ messages: z.array(message) });

  // Delivers a mail, finds it, and gives nixie's ID of it.
  const takeInMail = async (seed: Parameters<typeof mailbox.deliver>[0]) => {
    mailbox.deliver(seed);

    const result = await host.act('google.mail-search', { query: 'ladder' });

    invariant(result.kind === 'done', `the search ended ${result.kind}`);

    return found.parse(result.value).messages[0]?.messageID ?? '';
  };

  return {
    ...host,
    takeInMail,
    takeIn: (name: string, type: string, bytes: Uint8Array) =>
      takeInMail({ files: [{ name, type, bytes }] }),
  };
}

test('it reads a text attachment in parts', async () => {
  const ctx = await setupTest();

  const bytes = Buffer.from(`${'a'.repeat(19_999)}\n[L1] end`);

  const messageID = await ctx.takeIn('notes.txt', 'text/plain', bytes);

  const read = await ctx.act('google.mail-read-attachment', {
    messageID,
    attachmentID: '1',
    part: 2,
  });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      name: 'notes.txt',
      type: 'text/plain',
      bytes: 20_008,
      text: '[L1] end',
      part: 2,
      parts: 2,
      picture: null,
      file: null,
    },
  });
});

test('it reads the file of a mail that is that file alone', async () => {
  const ctx = await setupTest();

  const messageID = await ctx.takeInMail({
    onlyFile: { name: 'page.txt', type: 'text/plain', bytes: Buffer.from('The shed rota.') },
  });

  const mail = await ctx.act('google.mail-read', { messageID });
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '0' });

  expect(mail).toMatchObject({ value: { attachments: [{ attachmentID: '0' }] } });
  expect(read).toMatchObject({ value: { name: 'page.txt', text: 'The shed rota.' } });
});

test('it gives a picture as a file that the assistant sees', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const messageID = await ctx.takeIn('shed.png', 'image/png', picture);
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '1' });

  expect(read).toMatchObject({
    value: { text: null, picture: expect.any(String), file: null },
  });
});

test('it saves a PDF attachment with its original bytes', async () => {
  const ctx = await setupTest();

  const bytes = new Uint8Array([37, 80, 68, 70, 0, 255]);

  const messageID = await ctx.takeIn('shed.pdf', 'application/pdf', bytes);
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '1' });

  invariant(read.kind === 'done');

  const saved = z.object({ file: z.string() }).parse(read.value);

  const opened = await ctx.readOpenedFile(saved.file);

  expect({ value: read.value, opened }).toStrictEqual({
    value: {
      accountID: expect.any(String),
      name: 'shed.pdf',
      type: 'application/pdf',
      bytes: 6,
      text: null,
      part: 1,
      parts: 1,
      picture: null,
      file: saved.file,
    },
    opened: {
      kind: 'read',
      file: expect.objectContaining({ name: 'shed.pdf', mediaType: 'application/pdf' }),
      bytes,
    },
  });
});

test('it refuses an attachment that the message does not hold', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn('shed.pdf', 'application/pdf', new Uint8Array(3));
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '7' });

  expect(read).toMatchObject({
    outcome: {
      reason: 'The mail has no attachment with this ID. gmail_read lists the ones it has.',
    },
  });
});
