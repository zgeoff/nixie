import { expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

// Importing the entry would run the command, so this reads its text.
test('it passes no network or disk of its own, so the released command always uses the real ones', async () => {
  const text = await readFile(join(import.meta.dir, 'main.ts'), 'utf8');

  expect(text).not.toMatch(/openNetwork|readVolume|\bio\b|\.\.\./u);
});
