import { expect, test } from 'bun:test';
import { encodeTestPicture } from '../test-utils/encode-test-picture.ts';
import { startFilesHost } from '../test-utils/start-files-host.ts';

test('it lists each file with when it was saved, by what, in which thread and what it was made with', async () => {
  const host = await startFilesHost();

  const run = { type: 'shed.sitting', id: 'sitting-1' };
  const savedAtMs = host.host.clock.now();

  const made = await host.writeFile(
    'home',
    { name: 'harvest.csv' },
    {
      copies: [run, { type: 'shed.sitting', id: 'sitting-2' }],
    },
  );

  host.host.clock.advance(1000);

  const kept = await host.writeFile(null, { name: 'fence.csv' }, { by: 'attic' });
  const listed = await host.readList();

  expect(listed).toStrictEqual({
    files: [
      {
        file: kept,
        name: 'fence.csv',
        mediaType: 'text/csv',
        bytes: 7,
        durationMs: null,
        savedAtMs: savedAtMs + 1000,
        feature: 'attic',
        threadID: null,
        madeWith: null,
      },
      {
        file: made,
        name: 'harvest.csv',
        mediaType: 'text/csv',
        bytes: 7,
        durationMs: null,
        savedAtMs,
        feature: 'shed',
        threadID: 'home',
        madeWith: run,
      },
    ],
    next: null,
  });
});

test('it goes on from the end of a page whose last file was forgotten meanwhile', async () => {
  const host = await startFilesHost();
  const oldest = await host.writeFile(null, {});
  const middle = await host.writeFile(null, {});
  const newest = await host.writeFile(null, {});
  const first = await host.readList({ limit: 2 });

  await host.forgetFile(middle);

  const second = await host.readList({ limit: 2, after: first.next });

  expect([first, second].map((page) => page.files.map((file) => file.file))).toStrictEqual([
    [newest, middle],
    [oldest],
  ]);

  expect(second.next).toBeNull();
});

test.each([
  {
    title: 'PNG, JPEG, GIF and WebP images',
    input: { kind: 'image' },
    names: ['bed.webp', 'bed.gif', 'bed.jpg', 'bed.png'],
  },
  {
    title: 'other files, an SVG included,',
    input: { kind: 'other' },
    names: ['attic.csv', 'bed.svg', 'beds.csv'],
  },
  { title: 'the files of one feature', input: { feature: 'attic' }, names: ['attic.csv'] },
])('it lists $title alone when asked', async (row) => {
  const host = await startFilesHost();

  await host.writeFile(null, { name: 'beds.csv' });
  await host.writeFile(null, { name: 'bed.png', mediaType: 'image/png' });
  await host.writeFile(null, { name: 'bed.jpg', mediaType: 'image/jpeg' });
  await host.writeFile(null, { name: 'bed.gif', mediaType: 'image/gif' });
  await host.writeFile(null, { name: 'bed.webp', mediaType: 'image/webp' });
  await host.writeFile(null, { name: 'bed.svg', mediaType: 'image/svg+xml' });
  await host.writeFile(null, { name: 'attic.csv' }, { by: 'attic' });

  const listed = await host.readList(row.input);

  expect(listed.files.map((file) => file.name)).toStrictEqual([...row.names]);
});

test('it lists one file by its ID, and the files made with one thing', async () => {
  const host = await startFilesHost();

  const run = { type: 'shed.sitting', id: 'sitting-1' };
  const other = { type: 'shed.sitting', id: 'sitting-2' };

  const plan = await host.writeFile('home', { name: 'plan.csv' }, { copies: [run] });
  const costs = await host.writeFile('home', { name: 'costs.csv' }, { copies: [run] });

  await host.writeFile('home', { name: 'other.csv' }, { copies: [other] });

  const one = await host.readList({ file: plan });
  const made = await host.readList({ madeWith: run });

  expect([one, made].map((page) => page.files.map((file) => file.file))).toStrictEqual([
    [plan],
    [costs, plan],
  ]);
});

test('it leaves out a working part and a forgotten file', async () => {
  const host = await startFilesHost();
  const shown = await host.writeFile('home', { name: 'a.csv' });

  await host.writeFile('home', { name: 'stdout.txt' }, { isListed: false });

  const forgotten = await host.writeFile('home', { name: 'b.csv' });

  await host.forgetFile(forgotten);

  const listed = await host.readList();

  expect(listed.files.map((file) => file.file)).toStrictEqual([shown]);
});

test('it leaves out what you uploaded, unless you ask for the file or for what its message brought', async () => {
  const host = await startFilesHost();
  const picture = await encodeTestPicture({ width: 4, height: 3 }, 'png');
  const sent = await host.sendUpload('task', 'fence.png', picture);
  const listed = await host.readList();
  const one = await host.readList({ file: sent.file });
  const brought = await host.readList({ madeWith: { type: 'shed.sitting', id: sent.message } });

  expect(
    [listed, one, brought].map((page) => page.files.map((file) => [file.file, file.name])),
  ).toStrictEqual([[], [[sent.file, 'fence.png']], [[sent.file, 'fence.png']]]);
});

test('it leaves out a file whose record is damaged, and goes on after a page with none left', async () => {
  const host = await startFilesHost();
  const whole = await host.writeFile('home', { name: 'whole.csv' });
  const broken = await host.writeFile('home', { name: 'broken.csv' });

  await host.seedDamagedFile(broken);

  const first = await host.readList({ limit: 1 });
  const second = await host.readList({ limit: 1, after: first.next });

  expect({
    first: first.files,
    hasMore: first.next !== null,
    second: second.files.map((file) => file.file),
    end: second.next,
  }).toStrictEqual({ first: [], hasMore: true, second: [whole], end: null });
});

test('it lists a file whose record is damaged with no name when you ask for it, or for what it was made with', async () => {
  const host = await startFilesHost();

  const run = { type: 'shed.sitting', id: 'sitting-1' };

  const broken = await host.writeFile('home', { name: 'broken.csv' }, { copies: [run] });

  await host.seedDamagedFile(broken);

  const one = await host.readList({ file: broken });
  const made = await host.readList({ madeWith: run });

  expect([one, made].map((page) => page.files.map((file) => [file.file, file.name]))).toStrictEqual(
    [[[broken, null]], [[broken, null]]],
  );
});

test('it names the first thread that a file with no thread of its own was opened to', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile(null, {});

  await host.giveFile(file, 'task');
  await host.giveFile(file, 'home');

  const listed = await host.readList();

  expect(listed.files.map((entry) => entry['threadID'])).toStrictEqual(['task']);
});

test('it lists the files of an older store with the same facts after its tables are built again', async () => {
  const host = await startFilesHost();

  const run = { type: 'shed.sitting', id: 'sitting-1' };

  await host.writeFile('home', { name: 'harvest.csv' }, { copies: [run] });
  await host.writeFile(null, { name: 'part.csv' }, { isListed: false });
  await host.writeFile(null, { name: 'library.csv' }, { isShared: true });

  const before = await host.readList();

  await host.restartStale();

  const after = await host.readList();

  expect(after).toStrictEqual(before);
});

test('it keeps the same rows of a file that was given on and forgotten, live and after a rebuild', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', { name: 'beds.csv' });

  await host.giveFile(file, 'task');
  await host.forgetFile(file);

  const live = await host.readRows();

  await host.restartStale();

  const rebuilt = await host.readRows();

  expect(rebuilt).toStrictEqual(live);
});

test('it erases the list that named a file when the file is forgotten', async () => {
  const host = await startFilesHost();
  const file = await host.writeFile('home', { name: 'harvest.csv' });

  await host.readList();

  const forgot = await host.forgetFile(file);

  expect(forgot).toMatchObject({ kind: 'done', value: { erasedResults: 1 } });
});
