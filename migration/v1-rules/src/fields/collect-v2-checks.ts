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

  const lowered = checks.map((check) => pickLoweredCheck(check, operations, context.arguments));
  const changed = checks.filter((check, index) => lowered[index] !== check);

  const reasons = [
    ...describeArguments(records, 'names records by their v1 IDs, which v2 gives new IDs'),
    ...describeArguments(reshaped, 'takes other values in v2'),
    ...describeArguments(missing, "is an argument v2's tool no longer takes"),
    ...describeArguments(changed, 'is a value v2 lowercases before it judges it'),
  ];

  if (role === 'grant' && reasons.length > 0) {
    return { kind: 'unrepresentable', reason: `it checks ${reasons.join('; ')}` };
  }

  const kept = lowered.filter((_, index) => {
    const check = checks[index];

    return check !== undefined && ![...records, ...reshaped, ...missing].includes(check);
  });

  const attention = [
    ...describeLost(records, 'names records by their v1 IDs, which v2 does not keep'),
    ...describeLost(reshaped, 'reads an argument that takes other values in v2'),
    ...describeLost(missing, "reads an argument v2's tool no longer takes"),
    ...(changed.length > 0
      ? ['v2 lowercases a topic before it judges it, so the check now reads it lowercased']
      : []),
  ];

  return {
    kind: 'checks',
    checks: kept.map((check) => pick(check, ['arg', 'op', 'value'])),
    isBroadened: records.length + reshaped.length + missing.length > 0,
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
    (operations ?? Object.keys(RESHAPED_ARGUMENTS)).some(
      (operation) => RESHAPED_ARGUMENTS[operation]?.includes(arg) === true,
    )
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

// The arguments of each v2 operation whose input v2 trims and lowercases before a rule judges it.
const LOWERCASED_ARGUMENTS: Readonly<Record<string, readonly string[]>> = {
  'memory.remember': ['topic'],
  'memory.edit': ['topic'],
};

// The check with its value lowercased when every operation it can meet lowercases that argument, or
// the same check when nothing changes. A rule that names no operation meets each one that takes it.
function pickLoweredCheck(
  check: Readonly<Record<string, unknown>>,
  operations: readonly string[] | null,
  taken: ReadonlyMap<string, ReadonlySet<string>>,
): Readonly<Record<string, unknown>> {
  const arg = check['arg'];

  if (typeof arg !== 'string') {
    return check;
  }

  const met =
    operations ?? [...taken].flatMap(([operation, names]) => (names.has(arg) ? [operation] : []));

  const isLowered =
    met.length > 0 &&
    met.every((operation) => LOWERCASED_ARGUMENTS[operation]?.includes(arg) === true);

  if (!isLowered) {
    return check;
  }

  const value = pickLoweredValue(check['value']);

  return JSON.stringify(value) === JSON.stringify(check['value']) ? check : { ...check, value };
}

function pickLoweredValue(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.trim().toLowerCase();
  }

  return Array.isArray(value) ? value.map((item) => pickLoweredValue(item)) : value;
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
