import { expect, mock, test } from 'bun:test';
import { readAttachedFiles } from './read-attached-files.ts';
import type { AttachRequest } from './read-attached-files.ts';

function setupTest() {
  // Opens every file, unless a test's request says otherwise.
  const openFile = mock((file: File) => Promise.resolve(file));

  return {
    openFile,
    read: (request: Pick<AttachRequest, 'picked'> & Partial<AttachRequest>) =>
      readAttachedFiles({
        attached: [],
        canListen: true,
        readPicture: openFile,
        readRecording: openFile,
        ...request,
      }),
  };
}

test('it opens no more of a large pick than the message has room for, and says so', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    picked: Array.from(
      { length: 9 },
      (_, index) => new File(['x'], `room-${index}.png`, { type: 'image/png' }),
    ),
    attached: [{ id: 'one', kind: 'picture', file: new File(['x'], 'hall.png') }],
  });

  expect({
    names: read.files.map((attached) => attached.file.name),
    opened: ctx.openFile.mock.calls.length,
    notices: read.notices,
  }).toStrictEqual({
    names: ['room-0.png', 'room-1.png', 'room-2.png'],
    opened: 3,
    notices: ['A message takes up to 4 pictures.'],
  });
});

test('it takes the next picture in place of one the browser cannot open', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    picked: [
      new File(['x'], 'beach.heic'),
      ...Array.from(
        { length: 4 },
        (_, index) => new File(['x'], `room-${index}.png`, { type: 'image/png' }),
      ),
    ],
    readPicture: (file) =>
      file.name === 'beach.heic' ? Promise.reject(new Error('no decoder')) : Promise.resolve(file),
  });

  expect({ count: read.files.length, notices: read.notices }).toStrictEqual({
    count: 4,
    notices: ['This browser could not open a picture, so it was left out.'],
  });
});

test('it takes one recording', async () => {
  const ctx = setupTest();

  const read = await ctx.read({ picked: [new File(['x'], 'one.mp3'), new File(['x'], 'two.mp3')] });

  expect({
    names: read.files.map((attached) => attached.file.name),
    notices: read.notices,
  }).toStrictEqual({ names: ['one.mp3'], notices: ['A message takes 1 recording.'] });
});

test('it leaves out a recording that the browser cannot decode, and says why', async () => {
  const ctx = setupTest();

  const read = await ctx.read({
    picked: [new File(['no sound'], 'broken.wav')],
    readRecording: () => Promise.reject(new Error('no decoder')),
  });

  expect(read).toStrictEqual({
    files: [],
    notices: ['This browser could not open a recording, so it was left out.'],
  });
});

test('it takes no recording over 50 MB', async () => {
  const ctx = setupTest();

  const long = new File(['x'], 'long.wav');

  Object.defineProperty(long, 'size', { value: 50 * 1024 * 1024 + 1 });

  const read = await ctx.read({ picked: [long] });

  expect(read).toStrictEqual({ files: [], notices: ['A recording can be up to 50 MB.'] });
});

test.each([
  ['frogs.mp3', 'Nothing here can listen to a recording, so it was left out.'],
  ['seeds.pdf', 'A message takes pictures only, so a file was left out.'],
])('it leaves %s out when nothing can listen, and says why', async (name, notice) => {
  const ctx = setupTest();

  const read = await ctx.read({ picked: [new File(['x'], name)], canListen: false });

  expect(read).toStrictEqual({ files: [], notices: [notice] });
});

test('it says that a message takes recordings too, while something can listen', async () => {
  const ctx = setupTest();

  const read = await ctx.read({ picked: [new File(['x'], 'seeds.pdf')] });

  expect(read).toStrictEqual({
    files: [],
    notices: ['A message takes pictures and recordings only, so a file was left out.'],
  });
});
