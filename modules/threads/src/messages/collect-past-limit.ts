export interface LimitedMessage {
  readonly messageID: string;
  readonly senderID: string;

  // It asked to wake the thread, and came past the wake limit.
  readonly isPastLimit: boolean;
}

export interface LimitedSender {
  readonly senderID: string;

  // The first of its messages.
  readonly messageID: string;
  readonly count: number;
}

// Counts the messages past the wake limit for each thread that sent some, by its first one.
export function collectPastLimit(messages: readonly LimitedMessage[]): readonly LimitedSender[] {
  const limited = messages.filter((message) => message.isPastLimit);
  const groups = Map.groupBy(limited, (message) => message.senderID);

  return [...groups].flatMap(([senderID, sent]) =>
    sent.slice(0, 1).map((first) => ({
      senderID,
      messageID: first.messageID,
      count: sent.length,
    })),
  );
}
