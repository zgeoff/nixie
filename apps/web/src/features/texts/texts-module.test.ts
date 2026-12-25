import { expect, test } from 'bun:test';
import { pickUsableModules } from '../../system/modules/pick-usable-modules.ts';
import { textsModule } from './texts-module.ts';

test('it shows the page while no number is connected, when nixie offers nothing to read', () => {
  const shown = pickUsableModules([textsModule], new Set(['texts.connect', 'texts.disconnect']));

  expect(shown).toStrictEqual([textsModule]);
});
