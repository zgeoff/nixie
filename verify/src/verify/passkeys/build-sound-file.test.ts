import { expect, test } from 'bun:test';
import { buildSoundFile } from './build-sound-file.ts';

test('it builds a WAV file that says how long it is', () => {
  const bytes = buildSoundFile(3);

  const view = new DataView(bytes.buffer);
  const text = new TextDecoder().decode(bytes.subarray(0, 40));

  expect({
    kinds: [text.slice(0, 4), text.slice(8, 16), text.slice(36, 40)],
    seconds: view.getUint32(40, true) / view.getUint32(28, true),
    length: bytes.length,
  }).toStrictEqual({ kinds: ['RIFF', 'WAVEfmt ', 'data'], seconds: 3, length: 24_044 });
});
