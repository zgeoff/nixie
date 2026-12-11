const messageIDLine = /^message-id:\s*<(?<id>[^>]+)>\s*$/imu;

// Whether a raw mail's header names the Message-ID. Only the header, before the first blank line,
// counts, so a body that quotes the ID does not match.
export function hasMessageID(raw: Uint8Array, messageID: string): boolean {
  const text = new TextDecoder().decode(raw);

  const header = text.split(/\r?\n\r?\n/u, 1)[0] ?? '';
  const found = messageIDLine.exec(header);

  return found?.groups?.['id'] === messageID;
}
