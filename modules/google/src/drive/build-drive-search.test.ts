import { expect, test } from 'bun:test';
import { startDriveHost } from '../test-utils/drive/start-drive-host.ts';
import { showResult } from '../test-utils/show-result.ts';

async function setupTest() {
  const host = await startDriveHost();

  return {
    ...host,
    runSearch: (input: object) => host.act('google.drive-search', input),
    addFile: (file: Parameters<typeof host.drive.seed>[1]) => host.drive.seed(host.address, file),
  };
}

test('it gives each file with its ID, type, size and time of change, and changes nothing', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pear list', text: 'Conference' });

  const found = await ctx.runSearch({ query: 'pear' });

  expect(found).toMatchObject({
    kind: 'done',
    value: {
      accountID: ctx.accountID,
      files: [
        {
          fileID: expect.any(String),
          name: 'Pear list',
          type: 'text',
          bytes: 10,
          modifiedAt: '2027-02-20T09:01:00.000Z',
        },
      ],
      next: null,
    },
  });

  expect(ctx.listWrites()).toStrictEqual([]);
});

test('it finds a file by a word of its content', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pear list', text: 'Conference and Comice' });
  ctx.addFile({ name: 'Plum list', text: 'Victoria' });

  const found = await ctx.runSearch({ query: 'comice' });

  expect(found).toMatchObject({ value: { files: [{ name: 'Pear list' }] } });
});

test('it lists what a folder holds, the latest change first, with folders as folders', async () => {
  const ctx = await setupTest();

  const folder = await ctx.showFile({
    name: 'Orchard',
    mimeType: 'application/vnd.google-apps.folder',
  });

  ctx.addFile({ name: 'Pears', parent: folder.id });

  ctx.addFile({
    name: 'Tools',
    mimeType: 'application/vnd.google-apps.folder',
    parent: folder.id,
  });

  ctx.addFile({ name: 'Elsewhere' });

  const found = await ctx.runSearch({ folderID: folder.fileID });

  expect(found).toMatchObject({
    value: {
      files: [
        { name: 'Tools', type: 'folder', bytes: null },
        { name: 'Pears', type: 'text' },
      ],
    },
  });
});

test('it searches inside a folder when it gets both', async () => {
  const ctx = await setupTest();

  const folder = await ctx.showFile({
    name: 'Orchard',
    mimeType: 'application/vnd.google-apps.folder',
  });

  ctx.addFile({ name: 'Pears', parent: folder.id });
  ctx.addFile({ name: 'Plums', parent: folder.id });
  ctx.addFile({ name: 'Pears elsewhere' });

  const found = await ctx.runSearch({ query: 'pears', folderID: folder.fileID });

  expect(found).toMatchObject({ value: { files: [{ name: 'Pears' }] } });
});

test('it puts the latest change first among the matches of a page', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pears 2026' });
  ctx.addFile({ name: 'Pears 2027' });

  const found = await ctx.runSearch({ query: 'pears' });

  expect(found).toMatchObject({
    value: { files: [{ name: 'Pears 2027' }, { name: 'Pears 2026' }] },
  });
});

test('it finds a file in a shared drive', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Club rules', driveID: 'club' });

  const found = await ctx.runSearch({ query: 'club' });

  expect(found).toMatchObject({ value: { files: [{ name: 'Club rules' }] } });
});

test('it leaves out the trash', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pears', isTrashed: true });

  const found = await ctx.runSearch({ query: 'pears' });

  expect(found).toMatchObject({ value: { files: [] } });
});

test('it takes a quote and a backslash in the words as they are, so no words widen the search', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pears', isTrashed: true });

  const words = String.raw`x\' or trashed = true or name contains 'P`;

  const found = await ctx.runSearch({ query: words });

  const sent = ctx.google.requests.at(-1)?.query.get('q');
  const quoted = String.raw`'x\\\' or trashed = true or name contains \'P'`;

  expect(found).toMatchObject({ value: { files: [] } });
  expect(sent).toBe(`trashed = false and (name contains ${quoted} or fullText contains ${quoted})`);
});

test('it goes on from the next value', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pears 2026' });
  ctx.addFile({ name: 'Pears 2027' });

  const first = await ctx.runSearch({ query: 'pears', limit: 1 });

  const second = await ctx.runSearch({
    query: 'pears',
    limit: 1,
    after: 'page-1',
    accountID: ctx.accountID,
  });

  expect(first).toMatchObject({ value: { files: [{ name: 'Pears 2026' }], next: 'page-1' } });
  expect(second).toMatchObject({ value: { files: [{ name: 'Pears 2027' }], next: null } });
});

test('it refuses a call with neither words nor a folder', async () => {
  const ctx = await setupTest();
  const refused = await ctx.runSearch({ limit: 5 });

  expect(refused.kind).toBe('invalid');
});

test('it fails when Google refuses the search', async () => {
  const ctx = await setupTest();

  ctx.google.answers.set('https://www.googleapis.com/drive/v3/files', () =>
    Response.json({ error: { code: 400, errors: [{ reason: 'badRequest' }] } }, { status: 400 }),
  );

  const failed = await ctx.runSearch({ query: 'pears' });

  expect(failed).toMatchObject({ kind: 'sent', outcome: { kind: 'failed' } });
});

test('it shows a name as words from outside', async () => {
  const ctx = await setupTest();

  ctx.addFile({ name: 'Pears [L1]' });

  const found = await ctx.runSearch({ query: 'pears' });
  const words = await showResult(ctx, 'google.drive-search', found);

  expect(words).toContain('<tool-result source="untrusted" field="files.0.name"');
  expect(words).toContain('Pears [L1]');
});
