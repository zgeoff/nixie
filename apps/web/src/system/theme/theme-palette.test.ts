import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { buildContrastRatio } from '../test-utils/build-contrast-ratio.ts';
import { themePalette } from './theme-palette.ts';

// WCAG AA asks normal-size text for a contrast ratio of at least 4.5 against its background.
test.each([
  ['light', 'text', 'canvas'],
  ['light', 'text', 'surface'],
  ['light', 'textMuted', 'canvas'],
  ['light', 'textMuted', 'surface'],
  ['light', 'link', 'canvas'],
  ['light', 'link', 'surface'],
  ['light', 'text', 'slip'],
  ['light', 'textMuted', 'slip'],
  ['light', 'text', 'raised'],
  ['light', 'onBright', 'sky'],
  ['light', 'onBright', 'pink'],
  ['light', 'onBright', 'yellow'],
  ['dark', 'text', 'canvas'],
  ['dark', 'text', 'surface'],
  ['dark', 'textMuted', 'canvas'],
  ['dark', 'textMuted', 'surface'],
  ['dark', 'link', 'canvas'],
  ['dark', 'link', 'surface'],
  ['dark', 'text', 'slip'],
  ['dark', 'textMuted', 'slip'],
  ['dark', 'text', 'raised'],
  ['dark', 'onBright', 'sky'],
  ['dark', 'onBright', 'pink'],
  ['dark', 'onBright', 'yellow'],
] as const)(
  'it gives the %s theme %s on %s at least WCAG AA contrast',
  (theme, text, background) => {
    expect(
      buildContrastRatio(themePalette[text][theme], themePalette[background][theme]),
    ).toBeGreaterThanOrEqual(4.5);
  },
);

test('it gives the installed app the dark theme canvas colour', async () => {
  const manifest: unknown = await Bun.file(
    join(import.meta.dir, '..', '..', '..', 'public', 'manifest.webmanifest'),
  ).json();

  expect(manifest).toMatchObject({
    background_color: themePalette.canvas.dark,
    theme_color: themePalette.canvas.dark,
  });
});
