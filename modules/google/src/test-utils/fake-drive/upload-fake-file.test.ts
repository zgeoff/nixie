import { expect, test } from 'bun:test';
import { createFakeDrive } from './create-fake-drive';

function setupTest() {
  const drive = createFakeDrive();

  const renameFile = (id: string) =>
    drive.serve(
      new Request(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=multipart`, {
        method: 'PATCH',
        headers: { 'content-type': 'multipart/related; boundary=fence' },
        body: [
          '--fence',
          'Content-Type: application/json',
          '',
          '{"name":"Renamed"}',
          '--fence',
          'Content-Type: text/plain',
          '',
          'new text',
          '--fence--',
          '',
        ].join('\r\n'),
      }),
    );

  return { drive, renameFile };
}

test('it answers 404 to an update of a file a drive.file grant cannot reach', async () => {
  const ctx = setupTest();

  ctx.drive.scope = 'drive.file';

  const seeded = ctx.drive.seed({ name: 'Notes', text: 'old' });

  const response = await ctx.renameFile(seeded.id);

  expect(response?.status).toBe(404);
  expect(ctx.drive.files.get(seeded.id)?.name).toBe('Notes');
});

test('it updates a file when the grant is drive', async () => {
  const ctx = setupTest();
  const seeded = ctx.drive.seed({ name: 'Notes', text: 'old' });

  const response = await ctx.renameFile(seeded.id);

  expect(response?.status).toBe(200);
  expect(ctx.drive.files.get(seeded.id)?.name).toBe('Renamed');
});
