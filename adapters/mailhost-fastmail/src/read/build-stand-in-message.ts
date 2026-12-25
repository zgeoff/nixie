export interface StandInFields {
  readonly messageID: string | null;
  readonly from: string | null;
  readonly subject: string | null;
  readonly receivedAt: string;
  readonly size: number;
}

// A short message in place of one that is too large to read. It keeps the sender, the subject and
// the Message-ID, so the assistant sees that the mail came and who sent it.
export function buildStandInMessage(fields: StandInFields): Uint8Array {
  const messageID = fields.messageID === null ? null : `<${fields.messageID}>`;

  const lines = [
    ...header('Message-ID', messageID),
    ...header('From', fields.from),
    ...header('Date', new Date(fields.receivedAt).toUTCString()),
    ...header('Subject', fields.subject),
    'Content-Type: text/plain; charset=utf-8',
    '',
    `This message is ${String(Math.ceil(fields.size / (1024 * 1024)))} MiB, which is too large for nixie to read, so only its sender and subject are shown.`,
    '',
  ];

  return new TextEncoder().encode(lines.join('\r\n'));
}

function header(name: string, value: string | null): string[] {
  return value === null ? [] : [`${name}: ${value.replaceAll(/[\r\n]+/gu, ' ')}`];
}
