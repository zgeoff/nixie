import { expect, mock, test } from 'bun:test';
import { describeAttachmentLimits, readAttachedFiles } from './read-attached-files.ts';
import type { AttachRequest } from './read-attached-files.ts';

function setupTest() {
  // Opens every file, unless a test's request says otherwise.
  const openFile = mock((file: File) => Promise.resolve(file));

  return {
    openFile,
    read: (request: Pick<AttachRequest, 'picked'> & Partial<AttachRequest>) =>
      readAttachedFiles({
        attached: [],
        readPicture: openFile,
        ...request,
      }),
  };
}

test('it flags five pictures from two drafts until you take one off', async () => {
  const ctx = setupTest();

  const first = await ctx.read({
    picked: Array.from(
      { length: 4 },
      (_, index) => new File(['x'], `leaf-${index}.png`, { type: 'image/png' }),
    ),
  });

  const second = await ctx.read({ picked: [new File(['x'], 'stem.png', { type: 'image/png' })] });

  const combined = [...first.files, ...second.files];

  expect(describeAttachmentLimits(combined)).toStrictEqual(['A message takes up to 4 pictures.']);
  expect(describeAttachmentLimits(combined.slice(1))).toStrictEqual([]);
});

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

test('it attaches an unsupported audio format as a file', async () => {
  const ctx = setupTest();

  const file = new File(['sound data'], 'rain.aiff', { type: 'audio/aiff' });

  const read = await ctx.read({ picked: [file] });

  expect(read).toStrictEqual({
    files: [{ file, id: expect.any(String), kind: 'file' }],
    notices: [],
  });
});

test('it takes no recording over 50 MB', async () => {
  const ctx = setupTest();

  const long = new File(['x'], 'long.wav', { type: 'audio/wav' });

  Object.defineProperty(long, 'size', { value: 50 * 1024 * 1024 + 1 });

  const read = await ctx.read({ picked: [long] });

  expect(read).toStrictEqual({ files: [], notices: ['A recording can be up to 50 MB.'] });
});

test('it takes several arbitrary attachments alongside a recording', async () => {
  const ctx = setupTest();

  const recording = new File(['sound'], 'frogs.mp3', { type: 'audio/mpeg' });
  const paper = new File(['document'], 'seeds.pdf', { type: 'application/pdf' });
  const notes = new File(['notes'], 'notes');

  const read = await ctx.read({ picked: [recording, paper, notes] });

  expect(read).toStrictEqual({
    files: [
      { file: recording, id: expect.any(String), kind: 'recording' },
      { file: paper, id: expect.any(String), kind: 'file' },
      { file: notes, id: expect.any(String), kind: 'file' },
    ],
    notices: [],
  });
});

test('it leaves out a file over 50 MB', async () => {
  const ctx = setupTest();

  const file = new File(['x'], 'archive.zip', { type: 'application/zip' });

  Object.defineProperty(file, 'size', { value: 50 * 1024 * 1024 + 1 });

  const read = await ctx.read({ picked: [file] });

  expect(read).toStrictEqual({ files: [], notices: ['A file can be up to 50 MB.'] });
});
