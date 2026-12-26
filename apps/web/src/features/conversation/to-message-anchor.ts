// The ID of a message's element on the page, which a link scrolls to.
export function toMessageAnchor(messageID: string): string {
  return `message-${messageID}`;
}
