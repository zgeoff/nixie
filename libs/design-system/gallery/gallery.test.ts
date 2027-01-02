import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { Glob } from 'bun';

test('it has a section for every part that stays', async () => {
  // Each of these goes once its last caller moves to the part that replaces it, except TextField, which
  // gets its section with the change to its error.
  const leaving = new Set([
    'ApprovalBar',
    'ConfirmButtons',
    'ConfirmationDialog',
    'ConnectionHeading',
    'EditButton',
    'ListRow',
    'MemoryRow',
    'TextField',
  ]);

  const parts = await import('../src/index.ts');

  const folder = join(import.meta.dirname, 'sections');

  const names = await Array.fromAsync(new Glob('*.tsx').scan(folder));
  const texts = await Promise.all(names.map((name) => Bun.file(join(folder, name)).text()));

  const text = texts.join('\n');

  const missing = Object.keys(parts).filter(
    (name) =>
      /^[A-Z]/u.test(name) && !leaving.has(name) && !new RegExp(`<${name}[\\s/>]`, 'u').test(text),
  );

  expect(missing).toStrictEqual([]);
});
