// v1's element for text nixie writes into a turn, such as a summary or a delivered notice. The
// random ID only stops the body from closing the element early; the system prompt's position rule
// tells the model which elements come from nixie.
export interface SystemMessage {
  readonly type: string;
  readonly blockID: string;
  readonly at: string;
  readonly body: string;
}

export function frameSystemMessage(message: SystemMessage): string {
  return [
    `<system-message type="${message.type}" id="${message.blockID}" at="${message.at}">`,
    message.body,
    `</system-message id="${message.blockID}">`,
  ].join('\n');
}

// Whether a user message is a summary, so a compaction can tell it from the messages after it.
export function isSummaryText(text: string): boolean {
  return text.startsWith('<system-message type="summary" ');
}
