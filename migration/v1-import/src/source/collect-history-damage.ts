import type { Refusal, V1Attachment, V1Record } from '../types.ts';

// Links between v1 records and attachments that v1 itself never leaves broken. Each one found means
// the copy is damaged, and importing it would drop history or point at nothing.
export function collectHistoryDamage(
  records: readonly V1Record[],
  attachments: readonly V1Attachment[],
): Refusal[] {
  const bySequence = new Map(records.map((record) => [record.sequence, record]));

  const problems: string[] = [];

  for (const record of records) {
    if (record.parent !== null && !bySequence.has(record.parent)) {
      problems.push(
        `record ${String(record.sequence)} names parent ${String(record.parent)}, which does not exist`,
      );
    }
  }

  const positions = new Map<number, number[]>();

  for (const attachment of attachments) {
    const owner = bySequence.get(attachment.sequence);

    if (owner === undefined) {
      problems.push(
        `an attachment belongs to record ${String(attachment.sequence)}, which does not exist`,
      );
    } else if (owner.keyID === null) {
      problems.push(
        `record ${String(attachment.sequence)} has an attachment but no key to seal it`,
      );
    }

    positions.set(attachment.sequence, [
      ...(positions.get(attachment.sequence) ?? []),
      attachment.position,
    ]);
  }

  for (const [sequence, found] of positions) {
    const sorted = found.toSorted((left, right) => left - right);

    if (sorted.some((position, index) => position !== index)) {
      problems.push(
        `record ${String(sequence)} has attachments at positions ${sorted.join(', ')}, not 0 onward without gaps`,
      );
    }
  }

  return problems.map((problem) => ({
    code: 'source-damaged',
    detail: `${problem}; restore nixie.db from a backup`,
  }));
}
