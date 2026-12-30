import type { Message } from '../types.ts';
import type { Turn } from './types.ts';

export interface PlaceSentFilesInput {
  // oldest first
  readonly messages: readonly Message[];
  readonly turns: readonly Turn[];
  readonly youID: string;
}

export interface PlacedFiles {
  // Every message but the files that stand under a reply, oldest first. The lines and the notes of
  // the turns take their places among these.
  readonly messages: readonly Message[];

  // the files the assistant sent, each a message of its own, by the reply they stand right under
  readonly filesAfter: ReadonlyMap<string, readonly Message[]>;
}

// The files a turn sent show under its last reply. One of a turn that has made no reply since stays
// where it came.
export function placeSentFiles(input: PlaceSentFilesInput): PlacedFiles {
  const filesAfter = new Map<string, readonly Message[]>();

  const messages = input.messages.filter((message) => {
    const replyID = isSentFile(message, input.youID) ? findLastReplyID(message, input) : null;

    if (replyID === null) {
      return true;
    }

    filesAfter.set(replyID, [...(filesAfter.get(replyID) ?? []), message]);

    return false;
  });

  return { messages, filesAfter };
}

// nixie posts a file under the assistant's own actor, and what the assistant says under its thread.
function isSentFile(message: Message, youID: string): boolean {
  return (
    message.state === 'present' &&
    message.author.kind === 'actor' &&
    message.author.actorID !== youID &&
    (message.files ?? []).length > 0
  );
}

function findLastReplyID(sentFile: Message, input: PlaceSentFilesInput): string | null {
  const turn = input.turns.findLast(
    (candidate) =>
      candidate.tools.length > 0 &&
      candidate.startedAtMs <= sentFile.atMs &&
      sentFile.atMs <= (candidate.endedAtMs ?? Number.POSITIVE_INFINITY),
  );

  if (turn === undefined) {
    return null;
  }

  const endedAtMs = turn.endedAtMs ?? Number.POSITIVE_INFINITY;
  const later = input.messages.slice(input.messages.indexOf(sentFile) + 1);

  const reply = later.findLast(
    (message) =>
      message.messageID === turn.replyID ||
      message.sourceMessageID === turn.replyID ||
      (message.author.kind === 'sender' &&
        message.author.sender === 'assistant' &&
        message.atMs <= endedAtMs),
  );

  return reply?.messageID ?? null;
}
