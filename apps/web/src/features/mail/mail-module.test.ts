import { expect, test } from 'bun:test';
import { pickUsableModules } from '../../system/modules/pick-usable-modules.ts';
import { mailModule } from './mail-module.ts';

test('it shows the page while no mailbox is connected, when nixie offers no mail to read', () => {
  const shown = pickUsableModules(
    [mailModule],
    new Set(['mail.connect', 'mail.disconnect', 'mail.read-mailbox']),
  );

  expect(shown).toStrictEqual([mailModule]);
});
