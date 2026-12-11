import invariant from 'tiny-invariant';
import type { TestLogRecord } from './read-test-records';

// The kind of each record whose fields, erasable fields or attachments hold the text, as it is or
// base64-encoded, in log order. A record with a field or an attachment that the read could not
// decrypt fails the check, because the text could hide there.
export function collectRecordsHolding(
  records: readonly TestLogRecord[],
  text: string,
): readonly string[] {
  invariant(text.length >= 12, 'the text is long enough that its base64 forms match only it');

  const forms = [text, ...collectBase64Forms(text)];

  return records
    .filter((record) => {
      invariant(
        record.erasable.status !== 'unreadable' && record.attachments.status !== 'unreadable',
        `record ${record.sequence} has a field or an attachment that the read could not decrypt`,
      );

      // every stored field of the record, with each attachment read as text in place of its bytes
      const parts = [
        JSON.stringify(record, (_key, value: unknown) =>
          value instanceof Uint8Array ? '' : value,
        ),
        ...(record.attachments.status === 'readable'
          ? record.attachments.attachments.map((attachment) => new TextDecoder().decode(attachment))
          : []),
      ];

      return parts.some((part) => forms.some((form) => part.includes(form)));
    })
    .map((record) => record.kind);
}

// Base64 encodes 3 bytes as 4 characters, so the text reads differently at each of the 3 offsets it
// can start at in a longer encoded value. Each form keeps only the characters that the text alone
// decides.
function collectBase64Forms(text: string): readonly string[] {
  const bytes = new TextEncoder().encode(text);

  return [0, 1, 2].map((offset) => {
    const encoded = Buffer.concat([new Uint8Array(offset), bytes]).toString('base64');
    const start = Math.ceil((offset * 4) / 3);
    const end = Math.floor((offset + bytes.length) / 3) * 4;

    return encoded.slice(start, end);
  });
}
