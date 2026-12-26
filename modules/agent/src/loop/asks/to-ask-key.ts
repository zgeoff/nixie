// Names the sandbox that one ask runs in, which no other request shares.
export function toAskKey(requestID: string): string {
  return `ask-${requestID}`;
}
