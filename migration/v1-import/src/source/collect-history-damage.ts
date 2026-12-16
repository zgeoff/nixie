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
    const name = `record ${String(record.sequence)}`;

    if (record.parent !== null && !bySequence.has(record.parent)) {
      problems.push(`${name} names parent ${String(record.parent)}, which does not exist`);
    }

    if (record.keyID === null && record.sealed !== null) {
      problems.push(`${name} has sealed content but no key`);
    }

    for (const [column, text] of [
      ['payload', record.payload],
      ['decision', record.decision],
    ] as const) {
      const issue = text === null ? null : pickJsonObjectIssue(text);

      if (issue !== null) {
        problems.push(`the ${column} of ${name} ${issue}`);
      }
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

// v1 writes these columns with JSON.stringify of an object. The issue never quotes the text, which
// can hold user content. The v2 log refuses past 100 levels, and the sealed payload wraps each
// column a level deeper, so 90 leaves room.
const maxJsonDepth = 90;

function pickJsonObjectIssue(text: string): string | null {
  let parsed: unknown;

  try {
    parsed = JSON.parse(text);
  } catch {
    return 'is not JSON';
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return 'is not a JSON object';
  }

  return pickJsonDepth(parsed) > maxJsonDepth
    ? `nests deeper than ${String(maxJsonDepth)} levels`
    : null;
}

// Walks the value without recursion, so a deeply nested value cannot exhaust the stack.
function pickJsonDepth(value: unknown): number {
  let deepest = 0;
  const pending: [unknown, number][] = [[value, 1]];

  for (let next = pending.pop(); next !== undefined; next = pending.pop()) {
    const [item, depth] = next;

    if (typeof item === 'object' && item !== null) {
      deepest = Math.max(deepest, depth);

      if (depth <= maxJsonDepth) {
        for (const child of Object.values(item)) {
          pending.push([child, depth + 1]);
        }
      }
    }
  }

  return deepest;
}
