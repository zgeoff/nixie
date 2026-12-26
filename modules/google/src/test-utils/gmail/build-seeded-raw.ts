interface SeededFile {
  readonly name: string;
  readonly type: string;
  readonly bytes: Uint8Array;
}

export interface MailSeed {
  readonly from?: string;
  readonly to?: readonly string[];
  readonly cc?: readonly string[];
  readonly bcc?: readonly string[];
  readonly replyTo?: string;
  readonly subject?: string;

  // null for a mail that has HTML alone.
  readonly text?: string | null;
  readonly html?: string;
  readonly files?: readonly SeededFile[];

  // The whole mail in place of any text, as some scanners send a page.
  readonly onlyFile?: SeededFile;

  // Without angle brackets.
  readonly messageID?: string;
  readonly headers?: readonly (readonly [string, string])[];
}

// The raw message that a seed stands for, with one part for each of its texts and files.
export function buildSeededRaw(seed: MailSeed, id: string): Uint8Array {
  const headers = [
    ['From', seed.from ?? 'Sam Plum <sam@example.org>'],
    ['To', (seed.to ?? ['robin@library.example']).join(', ')],
    ...(seed.cc === undefined ? [] : [['Cc', seed.cc.join(', ')]]),
    ...(seed.bcc === undefined ? [] : [['Bcc', seed.bcc.join(', ')]]),
    ...(seed.replyTo === undefined ? [] : [['Reply-To', seed.replyTo]]),
    ['Subject', seed.subject ?? 'The orchard ladder'],
    ['Message-ID', `<${seed.messageID ?? `${id}@example.org`}>`],
    ...(seed.headers ?? []),
  ];

  const text = seed.text === undefined ? 'Is it free on Saturday?' : seed.text;

  const parts = [
    ...(text === null ? [] : [buildPart('text/plain; charset=UTF-8', Buffer.from(text))]),
    ...(seed.html === undefined
      ? []
      : [buildPart('text/html; charset=UTF-8', Buffer.from(seed.html))]),
    ...(seed.files ?? []).map((file) => buildFilePart(file)),
  ].map((part) => `--seeded\r\n${part.join('\r\n')}`);

  const head = headers.map(([name = '', value = '']) => `${name}: ${value}`);

  if (seed.onlyFile !== undefined) {
    return Buffer.from([...head, ...buildFilePart(seed.onlyFile), ''].join('\r\n'));
  }

  return Buffer.from(
    [
      ...head,
      'Content-Type: multipart/mixed; boundary="seeded"',
      '',
      ...parts,
      '--seeded--',
      '',
    ].join('\r\n'),
  );
}

function buildPart(type: string, bytes: Uint8Array, disposition?: string): string[] {
  return [
    `Content-Type: ${type}`,
    ...(disposition === undefined ? [] : [`Content-Disposition: ${disposition}`]),
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(bytes).toString('base64'),
  ];
}

function buildFilePart(file: SeededFile): string[] {
  return buildPart(file.type, file.bytes, `attachment; filename="${file.name}"`);
}
