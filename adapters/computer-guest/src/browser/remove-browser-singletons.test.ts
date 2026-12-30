import { expect, onTestFinished, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { removeBrowserSingletons } from './remove-browser-singletons.ts';

test('it removes the 3 singleton links, dangling or not, and keeps the rest of the profile', async () => {
  const profile = await mkdtemp(join(tmpdir(), 'remove-browser-singletons-'));

  onTestFinished(() => rm(profile, { recursive: true, force: true }));

  await mkdir(join(profile, 'Default'));
  await writeFile(join(profile, 'Default', 'Cookies'), 'session=ada');
  await writeFile(join(profile, 'Default', 'Preferences'), '{}');
  await writeFile(join(profile, 'Local State'), '{}');

  await Promise.all(
    ['SingletonLock', 'SingletonSocket', 'SingletonCookie'].map((name) =>
      symlink(join(profile, 'gone', name), join(profile, name)),
    ),
  );

  await removeBrowserSingletons(profile);

  const left = await readdir(profile, { recursive: true });

  expect(left.toSorted()).toStrictEqual([
    'Default',
    'Default/Cookies',
    'Default/Preferences',
    'Local State',
  ]);
});
