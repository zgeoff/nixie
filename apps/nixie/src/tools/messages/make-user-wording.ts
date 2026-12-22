import type { Listing, WiredRead } from '@heynixie/kernel';
import type { Message } from '@heynixie/threads';
import { makeMessageWording } from './make-message-wording.ts';
import type { MessageWordingOptions } from './types.ts';

export interface UserWordingOptions extends MessageWordingOptions {
  // The thread whose files a message may show.
  readonly threadID: string;

  // The operation behind a late result, or null once no installed feature has it.
  readonly findOperation: (operation: string) => Listing | null;
}

// Words a message that holds facts in place of words for the user's own view, as the thread's model
// reads it. It reads inside the caller's transaction.
export function makeUserWording(options: UserWordingOptions) {
  return async (wired: WiredRead, message: Message): Promise<string | null> => {
    const shortIDs = options.surface.shortIDs;
    const readFile = options.surface.readFile;

    const wordMessage = makeMessageWording({
      ...options,
      surface: {
        ...options.surface,
        shortIDs: {
          readShortID: (subject) => shortIDs.readShortID(subject, wired),
          resolve: (shortID) => shortIDs.resolve(shortID, wired),
        },
        ...(readFile === undefined
          ? {}
          : { readFile: (threadID, fileID) => readFile(threadID, fileID, wired) }),
      },
    });

    const worded = await wordMessage(message, options);

    return worded.text;
  };
}
