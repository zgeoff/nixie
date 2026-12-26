import { expect, test } from 'bun:test';
import { encodeTestPicture } from '../test-utils/encode-test-picture.ts';
import { startFilesHost } from '../test-utils/start-files-host.ts';

test('it names the picture and the part to show, with the file as its source', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });

  const region = { left: 0.5, top: 0.1, width: 0.2, height: 0.3 };

  const looked = await host.actInThread('home', 'files.look', { fileID: file, region });

  expect(looked).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    value: { picture: { file, region } },
    sources: [{ type: 'files.file', id: file }],
  });
});

test('it refuses a file that is no picture before the action begins', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', {});
  const looked = await host.actInThread('home', 'files.look', { fileID: file });

  expect(looked).toStrictEqual({
    kind: 'invalid',
    issues: [{ path: ['fileID'], message: 'the file is text/csv; give image/*' }],
  });
});

test.each([
  { title: 'starts past the right edge', region: { left: 1, top: 0, width: 0.5, height: 0.5 } },
  { title: 'has no width', region: { left: 0, top: 0, width: 0, height: 0.5 } },
  { title: 'is taller than the picture', region: { left: 0, top: 0, width: 0.5, height: 1.1 } },
])('it refuses a part that $title', async (row) => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });
  const looked = await host.actInThread('home', 'files.look', { fileID: file, region: row.region });

  expect(looked.kind).toBe('invalid');
});

test('it refuses a look at a picture whose record is damaged, and says so', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('home', { mediaType: 'image/png', bytes: picture });

  await host.seedDamagedFile(file);

  const looked = await host.actInThread('home', 'files.look', { fileID: file });

  expect(looked).toMatchObject({
    kind: 'invalid',
    issues: [{ path: ['fileID'], message: expect.stringContaining('damaged') }],
  });
});

test('it shows a photo that you sent to a task in the conversation too, and to no other task', async () => {
  const host = await startFilesHost();
  const photo = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const sent = await host.sendUpload('task', 'fence.png', photo);

  const file = sent.file;
  const fit = { longEdge: 1568, maxBytes: 5_000_000 };

  const looks = [
    await host.actInThread('task', 'files.look', { fileID: file }),
    await host.actInThread('home', 'files.look', { fileID: file }),
    await host.actInThread('other', 'files.look', { fileID: file }),
  ];

  const pictures = [
    await host.service.readThreadFile.readPicture('task', file, fit),
    await host.service.readThreadFile.readPicture('home', file, fit),
    await host.service.readThreadFile.readPicture('other', file, fit),
  ];

  const opened = await host.actInThread('other', 'files.open', { file });

  expect({
    looks: looks.map((looked) => looked.kind),
    pictures: pictures.map((picture) => picture.kind),
    opened: opened.kind,
  }).toStrictEqual({
    looks: ['done', 'done', 'invalid'],
    pictures: ['picture', 'picture', 'missing'],
    opened: 'refused',
  });
});

test('it opens a file that a task made to no other thread, the conversation included', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');
  const file = await host.writeFile('task', { mediaType: 'image/png', bytes: picture });
  const looked = await host.actInThread('home', 'files.look', { fileID: file });

  expect(looked.kind).toBe('invalid');
});

test('it opens a file saved as shared to every thread', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');

  const file = await host.writeFile(
    null,
    { mediaType: 'image/png', bytes: picture },
    { isShared: true },
  );

  const looked = await host.actInThread('task', 'files.look', { fileID: file });

  expect(looked.kind).toBe('done');
});

test('it opens a shared file to no thread once it is forgotten', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 40, height: 30 }, 'png');

  const file = await host.writeFile(
    null,
    { mediaType: 'image/png', bytes: picture },
    { isShared: true },
  );

  await host.forgetFile(file);

  const looked = await host.actInThread('task', 'files.look', { fileID: file });

  expect(looked.kind).toBe('invalid');
});
