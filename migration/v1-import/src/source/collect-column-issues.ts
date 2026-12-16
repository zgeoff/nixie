import type { V1Record } from '../types.ts';

// Each v1 writer of these columns, past and present, uses only these forms, and the import keeps
// them readable. A value in any other shape did not come from v1 and could carry text.
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

// A task ID is a fixed system task, a 10-character short ID, or a UUID.
const taskID = `(?:conversation|queue-check|memory-writer|memory-consolidator|[a-z][a-z0-9]{9}|${uuid})`;
const sha256 = '[0-9a-f]{64}';

const formats: readonly (readonly [keyof V1Record, RegExp])[] = [
  ['thread', new RegExp(`^${taskID}$`, 'u')],
  ['stepKey', new RegExp(`^${taskID}:[1-9][0-9]*$`, 'u')],
  ['keyID', new RegExp(`^${uuid}$`, 'u')],
  ['snapshotHash', new RegExp(`^${sha256}$`, 'u')],
  ['personaVersion', new RegExp(`^${sha256}$`, 'u')],
  ['jobVersion', new RegExp(`^${sha256}$`, 'u')],
  ['proposalID', new RegExp(`^${uuid}$`, 'u')],
  ['approvalID', new RegExp(`^${uuid}$`, 'u')],
  ['contentSource', /^(?:owner|owner_data|untrusted)$/u],
  ['promptCause', /^(?:direct_request|repeat|outside_steering|always_ask|ask_rule|no_rule)$/u],
];

// One line for each column with a value outside v1's forms, with a count and the first record.
// Never quotes a value.
export function collectColumnIssues(records: readonly V1Record[]): string[] {
  return formats.flatMap(([column, format]) => {
    const wrong = records.filter((record) => {
      const value = record[column];

      return value !== null && !(typeof value === 'string' && format.test(value));
    });

    const [first] = wrong;

    return first === undefined
      ? []
      : [
          `the ${column} of ${String(wrong.length)} record(s), first record ${String(first.sequence)}, is not in a form v1 writes`,
        ];
  });
}
