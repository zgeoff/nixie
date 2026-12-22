export interface LimitedMessages {
  // The thread that sent them, as the receiver knows it.
  readonly sender: string;
  readonly count: number;

  // What woke the receiver, such as a timer.
  readonly cause: string;

  // Whether a reply from the receiver would wake the sender.
  readonly canReplyWake: boolean;
}

// What a thread reads before the messages that came past the wake limit, in v1's words.
export function renderLimitedSummary(limited: LimitedMessages): string {
  const arrival =
    limited.count === 1
      ? `1 message from ${limited.sender} arrived after the exchange reached its limit, so it did not wake you.`
      : `${String(limited.count)} messages from ${limited.sender} arrived after the exchange reached its limit, so they did not wake you. Oldest first.`;

  const will = limited.canReplyWake ? 'will' : 'will not';

  return `${arrival} You woke for ${limited.cause}, so a reply from you ${will} wake ${limited.sender}.`;
}
