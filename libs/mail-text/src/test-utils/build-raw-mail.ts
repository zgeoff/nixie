export interface RawMail {
  readonly from?: string;
  readonly to?: string;
  readonly subject?: string;

  // Without its angle brackets, and null for a mail that names itself by nothing.
  readonly messageID?: string | null;
  readonly inReplyTo?: string;
  readonly text?: string;
  readonly html?: string;
  readonly attachments?: readonly { readonly name: string; readonly words: string }[];
}

const BOUNDARY = 'the-edge-of-a-part';

// The bytes of a mail as a mail service hands it over, from a stranger who writes every line of it.
export function buildRawMail(mail: RawMail = {}): Uint8Array {
  const messageID = mail.messageID === undefined ? 'first@example.org' : mail.messageID;

  const parts = [
    ...(mail.text === undefined && mail.html !== undefined
      ? []
      : [`Content-Type: text/plain; charset=utf-8\r\n\r\n${mail.text ?? 'See you there.'}`]),
    ...(mail.html === undefined
      ? []
      : [`Content-Type: text/html; charset=utf-8\r\n\r\n${mail.html}`]),
    ...(mail.attachments ?? []).map(
      (file) =>
        `Content-Type: text/csv; name="${file.name}"\r\nContent-Disposition: attachment; filename="${file.name}"\r\n\r\n${file.words}`,
    ),
  ];

  const lines = [
    `From: ${mail.from ?? 'Sam <sam@example.org>'}`,
    `To: ${mail.to ?? 'nixie@mail.example'}`,
    `Subject: ${mail.subject ?? 'Saturday at 10'}`,
    ...(messageID === null ? [] : [`Message-ID: <${messageID}>`]),
    ...(mail.inReplyTo === undefined ? [] : [`In-Reply-To: <${mail.inReplyTo}>`]),
    'MIME-Version: 1.0',
    `Content-Type: multipart/mixed; boundary="${BOUNDARY}"`,
    '',
    ...parts.flatMap((part) => [`--${BOUNDARY}`, part]),
    `--${BOUNDARY}--`,
    '',
  ];

  return new TextEncoder().encode(lines.join('\r\n'));
}
