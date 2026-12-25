import { expect, test } from 'bun:test';
import { readPickedFiles } from './read-picked-files.ts';

function setupTest() {
  return {
    buildFile: (path: string, content: string | Uint8Array<ArrayBuffer>) => {
      const file = new File([content], path.split('/').at(-1) ?? path);

      Object.defineProperty(file, 'webkitRelativePath', { value: path });

      return file;
    },
  };
}

test('#readPickedFiles gives each file by its path inside the folder, and names what is not text', async () => {
  const ctx = setupTest();

  const picked = await readPickedFiles([
    ctx.buildFile('kites/SKILL.md', 'Check the wind.'),
    ctx.buildFile('kites/beaches/north.md', 'Shallow.'),
    ctx.buildFile('kites/kite.png', new Uint8Array([0x89, 0xff, 0xfe])),
  ]);

  expect(picked).toStrictEqual({
    folder: 'kites',
    files: [
      { path: 'SKILL.md', text: 'Check the wind.' },
      { path: 'beaches/north.md', text: 'Shallow.' },
    ],
    leftOut: ['kite.png'],
    dotPaths: [],
  });
});

test('#readPickedFiles leaves out each path with a part that starts with a dot, and names a dot folder once', async () => {
  const ctx = setupTest();

  const picked = await readPickedFiles([
    ctx.buildFile('.kites/.gitignore', '*.log'),
    ctx.buildFile('.kites/.git/HEAD', 'ref: main'),
    ctx.buildFile('.kites/.git/objects/ab', new Uint8Array([0x89, 0xff, 0xfe])),
    ctx.buildFile('.kites/beaches/.cache/north.md', 'Old.'),
    ctx.buildFile('.kites/SKILL.md', 'Check the wind.'),
  ]);

  expect(picked).toStrictEqual({
    folder: '.kites',
    files: [{ path: 'SKILL.md', text: 'Check the wind.' }],
    leftOut: [],
    dotPaths: ['.gitignore', '.git', 'beaches/.cache'],
  });
});
