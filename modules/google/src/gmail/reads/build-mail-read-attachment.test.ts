import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startGoogleHost } from '../../test-utils/start-google-host.ts';

async function setupTest() {
  const host = await startGoogleHost();

  await host.setClient();
  await host.connect({ subject: '1001', address: 'robin@library.example' });

  const mailbox = host.google.gmail.open('robin@library.example');
  const message = z.object({ messageID: z.string() });
  const found = z.object({ messages: z.array(message) });

  return {
    ...host,

    // Delivers a mail that carries the file, finds it, and gives nixie's ID of it.
    takeIn: async (name: string, type: string, bytes: Uint8Array) => {
      mailbox.deliver({ files: [{ name, type, bytes }] });

      const result = await host.act('google.mail-search', { query: 'ladder' });

      invariant(result.kind === 'done', `the search ended ${result.kind}`);

      return found.parse(result.value).messages[0]?.messageID ?? '';
    },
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
      text: '(L1] end',
      part: 2,
      parts: 2,
      picture: null,
      unsupported: false,
    },
  });
});

test('it gives a picture as a file that the assistant sees', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const messageID = await ctx.takeIn('shed.png', 'image/png', picture);
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '1' });

  expect(read).toMatchObject({
    value: { text: null, picture: expect.any(String), unsupported: false },
  });
});

test('it says that it can not read any other type, and asks Gmail for none of its bytes', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn('shed.pdf', 'application/pdf', new Uint8Array(3));
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '1' });

  const last = ctx.google.requests.at(-1);

  expect(read).toMatchObject({ value: { name: 'shed.pdf', text: null, unsupported: true } });
  expect(last?.address).not.toContain('/attachments/');
});

test('it refuses an attachment that the message does not hold', async () => {
  const ctx = await setupTest();
  const messageID = await ctx.takeIn('shed.pdf', 'application/pdf', new Uint8Array(3));
  const read = await ctx.act('google.mail-read-attachment', { messageID, attachmentID: '7' });

  expect(read).toMatchObject({ kind: 'refused', refusal: { kind: 'no-attachment' } });
});
