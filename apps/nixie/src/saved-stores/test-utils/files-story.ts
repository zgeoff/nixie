import { buildMP3Bytes, encodeTestPicture } from '@heynixie/files/test-utils';
import { z } from 'zod';
import { HOUR_MS } from './constants.ts';
import type { StoryNixie, StoryPart } from './types.ts';

const storedFile = z.object({ file: z.string() });

// A photo and a recording you sent, a photo you forgot, one you never sent, and files that a feature
// saved, one of which you handed to the conversation.
export const FILES_STORY: StoryPart = {
  feature: 'files',
  write: async (nixie) => {
    const picture = await encodeTestPicture({ width: 8, height: 6 }, 'png');

    const photo = { name: 'hedge.png', mediaType: 'image/png', bytes: picture };

    await sendUpload(nixie, 'How tall is this hedge?', photo);

    await sendUpload(nixie, 'Which bird is this?', {
      name: 'robin.mp3',
      mediaType: 'audio/mpeg',
      bytes: buildMP3Bytes(2),
    });

    const forgotten = await sendUpload(nixie, 'Guess the present', {
      ...photo,
      name: 'present.png',
    });

    await nixie.act('kernel.forget', { subject: { type: 'files.file', id: forgotten } });

    const seedList = await nixie.act('shed.save-file', { name: 'seeds.csv' });

    await nixie.act('conversation.post', {
      text: 'Here is the seed list',
      files: [storedFile.parse(seedList).file],
    });

    await nixie.act('shed.save-file', { name: 'plan.txt' });
    await nixie.act('shed.save-file', { name: 'draft.txt' });

    await writeUpload(nixie, { ...photo, name: 'unsent.png' });

    // An upload that no message holds is dropped after an hour.
    nixie.advance(2 * HOUR_MS);

    await nixie.runWorker('files.clean-up');
  },
  reads: [
    { operation: 'files.list', input: { limit: 100 } },
    { operation: 'files.list', input: { kind: 'image', limit: 100 } },
  ],
};

interface Upload {
  readonly name: string;
  readonly mediaType: string;
  readonly bytes: Uint8Array;
}

async function sendUpload(nixie: StoryNixie, text: string, upload: Upload): Promise<string> {
  const file = await writeUpload(nixie, upload);

  await nixie.act('conversation.post', { text, files: [file] });

  return file;
}

async function writeUpload(nixie: StoryNixie, upload: Upload): Promise<string> {
  const room = await nixie.act('files.upload', {
    mediaType: upload.mediaType,
    bytes: upload.bytes.length,
  });

  const file = storedFile.parse(room).file;

  await nixie.writeUpload(file, { name: upload.name, bytes: upload.bytes });

  return file;
}
