import type { FileChooser } from 'playwright-core';
import { buildSoundFile } from './build-sound-file.ts';

// a picture of one white dot
const DOT =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==';

// Picks an invented file, as a person does who presses a button that opens the file picker: 12
// seconds of a tone for a button that takes sound, and a small picture for any other.
export async function answerFilePicker(chooser: FileChooser): Promise<void> {
  const accept = await chooser.element().getAttribute('accept');

  const file =
    accept?.startsWith('audio/') === true
      ? { name: 'greenhouse.wav', mimeType: 'audio/wav', buffer: Buffer.from(buildSoundFile(12)) }
      : { name: 'dot.png', mimeType: 'image/png', buffer: Buffer.from(DOT, 'base64') };

  await chooser.setFiles(file);
}
