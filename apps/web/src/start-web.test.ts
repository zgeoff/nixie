import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { themePalette } from '@heynixie/design-system';

test('it gives the installed app the dark theme canvas colour', async () => {
  const manifest: unknown = await Bun.file(
    join(import.meta.dir, '..', 'public', 'manifest.webmanifest'),
  ).json();

  expect(manifest).toMatchObject({
    background_color: themePalette.canvas.dark,
    theme_color: themePalette.canvas.dark,
  });
});
