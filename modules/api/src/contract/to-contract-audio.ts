import type { ownerMessageCodec } from '@heynixie/tasks/inbox';
import { z } from 'zod';

type OwnerAudio = NonNullable<ReturnType<typeof ownerMessageCodec.tryDecodePartial>>['audio'];

const namesSchema = z.array(z.string());

// The audio files of an owner message as the contract lists them, or nothing for a message with
// none. The file names are erasable text, so a message that holds its text holds them too.
export function toContractAudio(audio: OwnerAudio, storedNames: unknown) {
  if (audio === undefined) {
    return {};
  }

  const names = namesSchema.safeParse(storedNames);

  return {
    audio: audio.map((file, index) => {
      const name = names.success ? names.data[index] : undefined;

      return { ...file, ...(name === undefined ? {} : { name }) };
    }),
  };
}
