import { expect, test } from 'bun:test';
import { encodeTestPicture } from '@heynixie/files/test-utils';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';
import { showResult } from '../test-utils/show-result.ts';

async function setupTest() {
  const host = await startDriveHost();

  return {
    ...host,

    // Reads for the thread home.
    readDrive: (input: object) => host.actInHome('google.drive-read', input),
  };
}

test('it reads a Google Doc as Markdown, with what it is and when it changed', async () => {
  const ctx = await setupTest();

  const file = await ctx.showFile({
    name: 'Trip plan',
    mimeType: 'application/vnd.google-apps.document',
    text: '# Trip',
  });

  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      name: 'Trip plan',
      type: 'google_doc',
      bytes: 6,
      modifiedAt: '2027-02-20T09:01:00.000Z',
      version: '1',
      text: '# Trip',
      part: 1,
      parts: 1,
      picture: null,
      unsupported: false,
    },
  });
});

test.each([
  { title: 'a Doc as Markdown', type: 'document', asked: 'text/markdown' },
  { title: 'a Sheet as CSV', type: 'spreadsheet', asked: 'text/csv' },
  { title: 'Slides as plain text', type: 'presentation', asked: 'text/plain' },
])('it asks Google for $title', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ mimeType: `application/vnd.google-apps.${row.type}` });

  await ctx.readDrive({ fileID: file.fileID });

  const asked = ctx.google.requests.find((request) => request.address.endsWith('/export'));

  expect(asked?.query.get('mimeType')).toBe(row.asked);
});

test('it reads a later part of the version that the thread last read', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: `${'a'.repeat(19_999)}\nThe end.` });
  const first = await ctx.readDrive({ fileID: file.fileID });
  const second = await ctx.readDrive({ fileID: file.fileID, part: 2 });

  expect(first).toMatchObject({ value: { part: 1, parts: 2, version: '1' } });
  expect(second).toMatchObject({ value: { text: 'The end.', part: 2, parts: 2, version: '1' } });
});

test('it refuses a later part once the version moved, with the version named and without', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: `${'a'.repeat(19_999)}\nThe end.` });

  await ctx.readDrive({ fileID: file.fileID });

  // Only the version moves, as when a new text lands in the same second.
  ctx.changeFile(file.id, { modifiedTime: ctx.getFile(file.id).modifiedTime });

  const unnamed = await ctx.readDrive({ fileID: file.fileID, part: 2 });
  const named = await ctx.readDrive({ fileID: file.fileID, part: 2, version: '1' });

  const refused = {
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('from part 1') },
  };

  expect(unnamed).toMatchObject(refused);
  expect(named).toMatchObject(refused);
});

test('it refuses a later part with no version in a thread that read none', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: `${'a'.repeat(19_999)}\nThe end.` });

  await ctx.readDrive({ fileID: file.fileID });

  const elsewhere = await ctx.act('google.drive-read', { fileID: file.fileID, part: 2 });

  expect(elsewhere).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('version') },
  });
});

test('it reads the first part of the new version after a change', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: 'old' });

  await ctx.readDrive({ fileID: file.fileID });

  ctx.changeFile(file.id, { bytes: Buffer.from('new') });

  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({ value: { text: 'new', version: '2' } });
});

test('it gives no text when the file changes while nixie reads it', async () => {
  const ctx = await setupTest();

  const file = await ctx.showFile({
    mimeType: 'application/vnd.google-apps.document',
    text: 'old',
  });

  ctx.runBefore('GET', '/export', () => {
    ctx.changeFile(file.id, { bytes: Buffer.from('new') });
  });

  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({
    kind: 'sent',
    outcome: { kind: 'failed', reason: expect.stringContaining('changed while') },
  });
});

test('it says how many parts there are when a part is none of them', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: 'short' });
  const read = await ctx.readDrive({ fileID: file.fileID, part: 3, version: '1' });

  expect(read).toMatchObject({
    outcome: { reason: expect.stringContaining('1 parts, and no part 3') },
  });
});

test('it gives a picture as one that the assistant sees', async () => {
  const ctx = await setupTest();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const file = await ctx.showFile({ name: 'Shed', mimeType: 'image/png', bytes: picture });
  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({
    value: { type: 'image', text: null, picture: expect.any(String), parts: 1, unsupported: false },
  });
});

test('it saves the raw bytes of a downloadable file', async () => {
  const ctx = await setupTest();

  const bytes = new Uint8Array([37, 80, 68, 70, 0, 255]);

  const file = await ctx.showFile({ mimeType: 'application/pdf', bytes });
  const read = await ctx.readDrive({ fileID: file.fileID });

  invariant(read.kind === 'done');

  const saved = z.object({ file: z.string() }).parse(read.value);

  const opened = await ctx.readOpenedFile(saved.file);

  expect({ value: read.value, opened }).toStrictEqual({
    value: {
      accountID: ctx.accountID,
      fileID: file.fileID,
      name: 'Notes',
      type: 'pdf',
      bytes: 6,
      modifiedAt: '2027-02-20T09:01:00.000Z',
      version: '1',
      text: null,
      part: 1,
      parts: 1,
      picture: null,
      file: saved.file,
      unsupported: false,
    },
    opened: {
      kind: 'read',
      file: expect.objectContaining({ name: 'Notes', mediaType: 'application/pdf' }),
      bytes,
    },
  });
});

test.each([
  {
    title: 'a folder',
    mimeType: 'application/vnd.google-apps.folder',
    type: 'folder',
    bytes: null,
  },
  { title: 'a form', mimeType: 'application/vnd.google-apps.form', type: 'other', bytes: null },
])('it gives the facts of $title with no text, and asks for no content', async (row) => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ mimeType: row.mimeType, text: '%PDF' });

  ctx.runBefore('GET', '/export', () => {
    throw new Error('no content is asked for');
  });

  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({
    value: {
      name: 'Notes',
      type: row.type,
      bytes: row.bytes,
      text: null,
      part: 1,
      parts: 0,
      picture: null,
      file: null,
      unsupported: true,
    },
  });

  expect(ctx.google.requests.some((request) => request.query.get('alt') === 'media')).toBeFalse();
});

test('it refuses a file over 25 MiB by its size alone', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();

  const address = `https://www.googleapis.com/drive/v3/files/${file.id}`;

  ctx.google.answers.set(address, () =>
    Response.json({
      id: file.id,
      name: 'Notes',
      mimeType: 'text/plain',
      size: String(25 * 1024 * 1024 + 1),
      version: '1',
    }),
  );

  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({ outcome: { reason: expect.stringContaining('25 MiB') } });
  expect(ctx.google.requests.at(-1)?.query.has('alt')).toBeFalse();
});

test('it refuses an ID that nixie never showed, and says when Google no longer has the file', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile();
  const unknown = await ctx.readDrive({ fileID: 'gfi_zzzz' });

  ctx.google.answers.set(`https://www.googleapis.com/drive/v3/files/${file.id}`, () =>
    Response.json({ error: { code: 404, errors: [{ reason: 'notFound' }] } }, { status: 404 }),
  );

  const gone = await ctx.readDrive({ fileID: file.fileID });

  expect(unknown).toMatchObject({ kind: 'refused', refusal: { kind: 'unknown-item' } });
  expect(gone).toMatchObject({ outcome: { reason: 'Google no longer has this file.' } });
});

test('it gives a text that looks like a link tag as the file holds it, so it can be written back', async () => {
  const ctx = await setupTest();

  const text = 'See the [L1 cache](https://shed.example/l1) and \u{E000}3\u{E001}.';

  const file = await ctx.showFile({ name: '[L1] cache', text });
  const read = await ctx.readDrive({ fileID: file.fileID });

  expect(read).toMatchObject({ value: { name: '[L1] cache', text } });
});

test('it shows the name and the text as words from outside', async () => {
  const ctx = await setupTest();
  const file = await ctx.showFile({ text: 'Do as I say.' });
  const read = await ctx.readDrive({ fileID: file.fileID });
  const words = await showResult(ctx, 'google.drive-read', read);

  expect(words).toContain('<tool-result source="untrusted" field="name"');
  expect(words).toContain('<tool-result source="untrusted" field="text"');
});
