import { expect, test } from 'bun:test';
import { pickUsableModules } from '../../system/modules/pick-usable-modules.ts';
import { textsModule } from './texts-module.ts';

test('it shows the page to whoever may connect a number', () => {
  const shown = pickUsableModules([textsModule], new Set(['texts.connect']));

  expect(shown).toStrictEqual([textsModule]);
});
