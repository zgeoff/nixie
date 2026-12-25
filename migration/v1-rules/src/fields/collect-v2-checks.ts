import { pick } from '@zgeoff/std';
import type { ConversionContext } from '../types.ts';
import { isV1RecordCheck } from './is-v1-record-check.ts';

export type ChecksResult =
  | {
      readonly kind: 'checks';

      // the checks v2 can judge, or empty when none is left
      readonly checks: readonly Readonly<Record<string, unknown>>[];

      // true when a hold let a check go, and so holds more than v1 did
      readonly isBroadened: boolean;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

// Reads v1's checks as v2 checks over the operations the fields name, or every operation when they
// name none. A check v2 could never meet (one on v1 record IDs, or on an argument the v2 input
// lacks) is let go from a hold, which then holds more, and makes a grant unrepresentable.
export function collectV2Checks(
  checks: readonly Readonly<Record<string, unknown>>[],
  role: 'grant' | 'hold',
  operations: readonly string[] | null,
  context: Pick<ConversionContext, 'arguments'>,
): ChecksResult {
  const records = checks.filter((check) => isV1RecordCheck(check['arg'], operations));
  const reshaped = checks.filter((check) => isReshapedCheck(check['arg'], operations));

  const missing = checks.filter(
    (check) =>
      !records.includes(check) &&
      !reshaped.includes(check) &&
      !isTakenByV2(check['arg'], operations, context.arguments),
  );

  // v1 read the subject of the item when an edit named none, and v2 reads what the edit names.
  const partial =
    role === 'hold' && (operations ?? ['memory.edit']).includes('memory.edit')
      ? checks.filter((check) => check['arg'] === 'subject' && !missing.includes(check))
      : [];

  const reasons = [
    ...describeArguments(records, 'names records by their v1 IDs, which v2 gives new IDs'),
    ...describeArguments(reshaped, 'takes other values in v2'),
    ...describeArguments(missing, "is an argument v2's tool no longer takes"),
  ];

  if (role === 'grant' && reasons.length > 0) {
    return { kind: 'unrepresentable', reason: `it checks ${reasons.join('; ')}` };
  }

  const dropped = [...records, ...reshaped, ...missing, ...partial];
  const kept = checks.filter((check) => !dropped.includes(check));

  const attention = [
    ...describeLost(records, 'names records by their v1 IDs, which v2 does not keep'),
    ...describeLost(reshaped, 'reads an argument that takes other values in v2'),
    ...describeLost(missing, "reads an argument v2's tool no longer takes"),
    ...describeLost(partial, 'reads a subject that a v2 edit can leave out'),
  ];

  return {
    kind: 'checks',
    checks: kept.map((check) => pick(check, ['arg', 'op', 'value'])),
    isBroadened: dropped.length > 0,
    attention,
  };
}

// The arguments of each v2 operation that kept their v1 name and take other values, such as a time that
// v1 took as text and v2 judges as a number.
const RESHAPED_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  'threads.read': ['after', 'from', 'include', 'to'],
};

function isReshapedCheck(arg: unknown, operations: readonly string[] | null): boolean {
  return (
    typeof arg === 'string' &&
    (operations ?? []).some((operation) => RESHAPED_ARGUMENTS[operation]?.includes(arg) === true)
  );
}

// Whether v2 takes the argument on every operation named, or on some operation when none is.
function isTakenByV2(
  arg: unknown,
  operations: readonly string[] | null,
  taken: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  if (typeof arg !== 'string') {
    return false;
  }

  return operations === null
    ? [...taken.values()].some((names) => names.has(arg))
    : operations.every((operation) => taken.get(operation)?.has(arg) === true);
}

function describeArguments(
  checks: readonly Readonly<Record<string, unknown>>[],
  why: string,
): string[] {
  return checks.length === 0 ? [] : [`${listArguments(checks)}, which ${why}`];
}

function listArguments(checks: readonly Readonly<Record<string, unknown>>[]): string {
  return [...new Set(checks.map((check) => String(check['arg'])))].join(', ');
}

function describeLost(checks: readonly Readonly<Record<string, unknown>>[], why: string): string[] {
  return checks.length === 0
    ? []
    : [`v1's check on ${listArguments(checks)} ${why}, so the rule now holds every such call`];
}
