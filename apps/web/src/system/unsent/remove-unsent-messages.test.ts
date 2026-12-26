import { expect, test } from 'bun:test';
import { buildStubDevice } from '../test-utils/build-stub-device.ts';
import { removeUnsentMessages } from './remove-unsent-messages.ts';

test('it removes every message, discard and file, and leaves the name of the session that signed out', async () => {
  const device = buildStubDevice();

  device.texts.set('nixie.unsent.message.press-1', '{}');
  device.texts.set('nixie.unsent.discards', '["press-0"]');
  device.texts.set('nixie.theme', 'dark');
  device.files.set('press-1', [new File(['a leaf'], 'leaf.png')]);

  await removeUnsentMessages(device.buildTab(), 'session-1');

  expect({ texts: [...device.texts.keys()], files: device.files.size }).toStrictEqual({
    texts: ['nixie.theme', 'nixie.unsent.signed-out'],
    files: 0,
  });
});
