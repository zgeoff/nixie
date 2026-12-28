import { expect, test } from 'bun:test';
import { linkSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { readFoldersIssue } from './read-folders-issue.ts';

function setupTest() {
  const folder = createTempDir('nixie-folders').path;

  mkdirSync(join(folder, 'files'));
  writeFileSync(join(folder, 'root.key'), 'a root key');
  writeFileSync(join(folder, 'files', 'b7e3c1a0-file'), 'a picture');

  return {
    folder,
    readIssue: (more: Partial<Parameters<typeof readFoldersIssue>[0]> = {}) =>
      readFoldersIssue({
        filesDir: join(folder, 'files'),
        dataPath: join(folder, 'nixie.db'),
        rootKeyPath: join(folder, 'root.key'),
        requestCopiesDir: null,
        sources: [],
        ...more,
      }),
  };
}

test('it finds nothing wrong with a files folder and a root key outside it', () => {
  const ctx = setupTest();

  expect(ctx.readIssue()).toBeNull();
});

test('it asks for no root key when no files folder is set', () => {
  const ctx = setupTest();

  expect(ctx.readIssue({ filesDir: null, rootKeyPath: null })).toBeNull();
});

test.each(['files', 'files/copies', 'other/../files/copies', 'linked/copies'])(
  'it refuses to keep copies of requests at %s, inside a folder that a backup takes',
  (name) => {
    const ctx = setupTest();

    symlinkSync(join(ctx.folder, 'files'), join(ctx.folder, 'linked'));

    const issue = ctx.readIssue({ requestCopiesDir: `${ctx.folder}/${name}` });

    expect(issue?.reason).toBe('request-copies-dir');
  },
);

test('it takes a folder for the copies of requests beside the others', () => {
  const ctx = setupTest();

  expect(ctx.readIssue({ requestCopiesDir: join(ctx.folder, 'files-copies') })).toBeNull();
});

test('it refuses a store in the files folder, whose keys a backup would carry off', () => {
  const ctx = setupTest();
  const issue = ctx.readIssue({ dataPath: join(ctx.folder, 'files', 'nixie.db') });

  expect(issue?.reason).toBe('store-in-files-folder');
});

test('it refuses when the root key file sits in the files folder', () => {
  const ctx = setupTest();
  const rootKeyPath = join(ctx.folder, 'files', 'root.key');

  writeFileSync(rootKeyPath, 'a root key');

  const issue = ctx.readIssue({ rootKeyPath });

  expect(issue).toStrictEqual({
    reason: 'root-key-in-folder',
    detail: expect.stringContaining(join(ctx.folder, 'files')),
  });
});

test('it refuses a root key path that is a symlink into the files folder', () => {
  const ctx = setupTest();

  writeFileSync(join(ctx.folder, 'files', 'kept.key'), 'a root key');
  symlinkSync(join(ctx.folder, 'files', 'kept.key'), join(ctx.folder, 'linked.key'));

  const issue = ctx.readIssue({ rootKeyPath: join(ctx.folder, 'linked.key') });

  expect(issue?.reason).toBe('root-key-in-folder');
});

test('it refuses a hard link to the root key in the files folder', () => {
  const ctx = setupTest();

  linkSync(join(ctx.folder, 'root.key'), join(ctx.folder, 'files', 'spare.key'));

  const issue = ctx.readIssue();

  expect(issue?.reason).toBe('root-key-in-folder');
});

test('it refuses a hard link to the root key in a folder whose files a restore would add', () => {
  const ctx = setupTest();
  const source = join(ctx.folder, 'saved', 'files');

  mkdirSync(source, { recursive: true });
  linkSync(join(ctx.folder, 'root.key'), join(source, 'spare.key'));

  const issue = ctx.readIssue({
    sources: [{ name: 'the files folder of the backup', path: source }],
  });

  expect(issue).toStrictEqual({
    reason: 'root-key-in-folder',
    detail: expect.stringContaining('the files folder of the backup'),
  });
});

test('it allows a hard link to the root key that sits outside the files folder', () => {
  const ctx = setupTest();

  linkSync(join(ctx.folder, 'root.key'), join(ctx.folder, 'spare.key'));

  expect(ctx.readIssue()).toBeNull();
});

test.each([
  { name: 'is unset', rootKeyPath: null, reason: 'no-root-key-path' },
  { name: 'names no file', rootKeyPath: '/nowhere/root.key', reason: 'no-root-key' },
])('it refuses to use the files folder while the root key path $name', (row) => {
  const ctx = setupTest();
  const issue = ctx.readIssue({ rootKeyPath: row.rootKeyPath });

  expect(issue?.reason).toBe(row.reason);
});
