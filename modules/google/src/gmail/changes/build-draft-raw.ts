interface NewHeaders {
  // Without angle brackets.
  readonly messageID: string;
  readonly to: readonly string[];
  readonly cc: readonly string[];
  readonly bcc: readonly string[];
}

const REPLACED: ReadonlySet<string> = new Set(['message-id', 'to', 'cc', 'bcc']);

// The raw message of a draft with a Message-ID of nixie's and with the people that were checked in place
// of its own, so it reaches them and nobody that another reader finds in its headers. The rest stays as
// it is, byte by byte.
export function buildDraftRaw(raw: Uint8Array, headers: NewHeaders): Uint8Array {
  const text = Buffer.from(raw).toString('latin1');
  const end = /\r?\n\r?\n/u.exec(text);
  const head = end === null ? text : text.slice(0, end.index);
  const rest = end === null ? '\r\n\r\n' : text.slice(end.index);

  // A line that starts with a space goes on with the header before it.
  const kept = head
    .split(/\r?\n(?![ \t])/u)
    .filter((header) => !REPLACED.has(header.slice(0, header.indexOf(':')).trim().toLowerCase()));

  const lines = [
    `Message-ID: <${headers.messageID}>`,
    ...buildPeople('To', headers.to),
    ...buildPeople('Cc', headers.cc),
    ...buildPeople('Bcc', headers.bcc),
    ...kept,
  ];

  return Buffer.from(`${lines.join('\r\n')}${rest}`, 'latin1');
}

function buildPeople(name: string, addresses: readonly string[]): string[] {
  return addresses.length === 0 ? [] : [`${name}: ${addresses.join(',\r\n ')}`];
}
