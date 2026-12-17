import { expect, onTestFinished, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { readDefinitionsFolder } from './read-definitions-folder.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'read-definitions-folder-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    folder,
    writeFile: (path: string, text: string) => {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), text);
    },
  };
}

test('it hashes the definitions files and skips every other file', async () => {
  const ctx = setupTest();

  ctx.writeFile('nixie.yaml', 'format: 4\n');
  ctx.writeFile('persona.md', '# Persona\n');
  ctx.writeFile('README.md', 'About these definitions.\n');
  ctx.writeFile('.git/HEAD', 'ref: refs/heads/main\n');
  ctx.writeFile('notes/beds.md', 'Beds.\n');
  ctx.writeFile('prompts/session.txt', 'Not a prompt.\n');

  const folder = await readDefinitionsFolder(ctx.folder);

  expect(folder).toStrictEqual({
    kind: 'read',
    path: ctx.folder,
    contentHashes: ['1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207'],
    files: new Map([
      ['nixie.yaml', new TextEncoder().encode('format: 4\n')],
      ['persona.md', new TextEncoder().encode('# Persona\n')],
    ]),
  });
});

test('it hashes a skill file in the folder', async () => {
  const ctx = setupTest();

  ctx.writeFile('nixie.yaml', 'format: 4\n');
  ctx.writeFile('persona.md', '# Persona\n');
  ctx.writeFile('skills/compost/SKILL.md', 'Turn the heap weekly.\n');

  const folder = await readDefinitionsFolder(ctx.folder);

  expect(folder).toStrictEqual({
    kind: 'read',
    path: ctx.folder,
    contentHashes: ['c612fc024a20270396a970ca8c87f6cbf516e8ab682787f6d21c210989f6f427'],
    files: expect.any(Map),
  });
});

test('it hashes a folder with voice settings both with and without them', async () => {
  const ctx = setupTest();

  ctx.writeFile('nixie.yaml', 'format: 4\n');
  ctx.writeFile('persona.md', '# Persona\n');
  ctx.writeFile('voice/voice.yaml', 'voice: calm\n');

  const folder = await readDefinitionsFolder(ctx.folder);

  expect(folder).toStrictEqual({
    kind: 'read',
    path: ctx.folder,
    contentHashes: [
      '0c8fa307150affca4f6abfb5ea5dc87fd36e20db6ec279ae4be2238cd27497bc',
      '1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207',
    ],
    files: expect.any(Map),
  });
});

test('it skips a symlink inside the folder, as v1 did', async () => {
  const ctx = setupTest();

  ctx.writeFile('nixie.yaml', 'format: 4\n');
  ctx.writeFile('persona.md', '# Persona\n');

  symlinkSync(join(ctx.folder, 'persona.md'), join(ctx.folder, 'places.yaml'));

  const folder = await readDefinitionsFolder(ctx.folder);

  expect(folder).toStrictEqual({
    kind: 'read',
    path: ctx.folder,
    contentHashes: ['1005aa8b175865a5dd17a9babba6e01b1c085d629b56a9902e73feeff4733207'],
    files: expect.any(Map),
  });
});

test('it reports a folder that does not exist as unreadable', async () => {
  const ctx = setupTest();
  const missing = join(ctx.folder, 'missing');

  const folder = await readDefinitionsFolder(missing);

  expect(folder).toStrictEqual({
    kind: 'unreadable',
    path: missing,
    reason: expect.stringContaining('no such file or directory'),
  });
});

test('it reports no folder as absent', async () => {
  const folder = await readDefinitionsFolder(null);

  expect(folder).toStrictEqual({ kind: 'absent' });
});
