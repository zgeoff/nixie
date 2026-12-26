import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseSettingsClear } from './parse-settings-clear.ts';

test('it reads the version and the keys, and drops a field it does not know', () => {
  const clear = parseSettingsClear('orchard.settings-changed', {
    settings: { version: 2, keys: ['zone'], stale: true },
    stale: true,
  });

  expect(clear).toStrictEqual({ version: 2, keys: ['zone'] });
});

test.each([
  [{ settings: { version: 0, keys: ['zone'] } }, 'settings.version'],
  [{ settings: { version: 2, keys: [] } }, 'settings.keys'],
  [{}, 'settings'],
  [null, 'content'],
])('it refuses %o, and names the kind and the field', (clear, field) => {
  expect(() => parseSettingsClear('orchard.settings-changed', clear)).toThrowWithMessage(
    UnreadableEventError,
    `orchard.settings-changed has no usable ${field}`,
  );
});
