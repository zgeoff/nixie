import { expect, mock, test } from 'bun:test';
import { readAttachedFiles } from './read-attached-files.ts';

test('it opens no more of a large pick than the message has room for, and says so', async () => {
  const readPicture = mock((file: File) => Promise.resolve(file));

  const read = await readAttachedFiles({
    picked: Array.from(
      { length: 9 },
      (_, index) => new File(['x'], `room-${index}.png`, { type: 'image/png' }),
    ),
    attached: [{ id: 'one', kind: 'picture', file: new File(['x'], 'hall.png') }],
    canListen: true,
    readPicture,
  });

  expect({
    names: read.files.map((attached) => attached.file.name),
    opened: readPicture.mock.calls.length,
    notices: read.notices,
  }).toStrictEqual({
    names: ['room-0.png', 'room-1.png', 'room-2.png'],
    opened: 3,
    notices: ['A message takes up to 4 pictures.'],
  });
});

test('it takes the next picture in place of one the browser cannot open', async () => {
  const read = await readAttachedFiles({
    picked: [
      new File(['x'], 'beach.heic'),
      ...Array.from(
        { length: 4 },
        (_, index) => new File(['x'], `room-${index}.png`, { type: 'image/png' }),
      ),
    ],
    attached: [],
    canListen: true,
    readPicture: (file) =>
      file.name === 'beach.heic' ? Promise.reject(new Error('no decoder')) : Promise.resolve(file),
  });

  expect({ count: read.files.length, notices: read.notices }).toStrictEqual({
    count: 4,
    notices: ['This browser could not open a picture, so it was left out.'],
  });
});

test('it takes one recording', async () => {
  const read = await readAttachedFiles({
    picked: [new File(['x'], 'one.mp3'), new File(['x'], 'two.mp3')],
    attached: [],
    canListen: true,
    readPicture: (file) => Promise.resolve(file),
  });

  expect({
    names: read.files.map((attached) => attached.file.name),
    notices: read.notices,
  }).toStrictEqual({ names: ['one.mp3'], notices: ['A message takes 1 recording.'] });
});

test('it takes no recording over 50 MB', async () => {
  const long = new File(['x'], 'long.wav');

  Object.defineProperty(long, 'size', { value: 50 * 1024 * 1024 + 1 });

  const read = await readAttachedFiles({
    picked: [long],
    attached: [],
    canListen: true,
    readPicture: (file) => Promise.resolve(file),
  });

  expect(read).toStrictEqual({ files: [], notices: ['A recording can be up to 50 MB.'] });
});

test.each([
  ['frogs.mp3', 'Nothing here can listen to a recording, so it was left out.'],
  ['seeds.pdf', 'A message takes pictures only, so a file was left out.'],
])('it leaves %s out when nothing can listen, and says why', async (name, notice) => {
  const read = await readAttachedFiles({
    picked: [new File(['x'], name)],
    attached: [],
    canListen: false,
    readPicture: (file) => Promise.resolve(file),
  });

  expect(read).toStrictEqual({ files: [], notices: [notice] });
});

test('it says that a message takes recordings too, while something can listen', async () => {
  const read = await readAttachedFiles({
    picked: [new File(['x'], 'seeds.pdf')],
    attached: [],
    canListen: true,
    readPicture: (file) => Promise.resolve(file),
  });

  expect(read).toStrictEqual({
    files: [],
    notices: ['A message takes pictures and recordings only, so a file was left out.'],
  });
});
