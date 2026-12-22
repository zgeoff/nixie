import { checkCondition } from '@heynixie/rules';
import type { FieldsRole } from './fields/types.ts';

export type ConditionRead =
  | {
      readonly kind: 'condition';
      readonly cel: string | null;
      readonly attention: readonly string[];
    }
  | { readonly kind: 'unrepresentable'; readonly reason: string };

const SHARED_CONDITION_NAMES = new Set(['args', 'now']);

// A v1 condition as v2 reads it, or null for none. When v2 reads one of its names another way, or not
// at all, a hold lets the condition go and so holds more, and a grant is unrepresentable.
export function pickCondition(cel: unknown, role: FieldsRole): ConditionRead {
  if (typeof cel !== 'string') {
    return { kind: 'condition', cel: null, attention: [] };
  }

  const read = collectConditionNames(cel);
  const foreign = read.filter((name) => !SHARED_CONDITION_NAMES.has(name));
  const isChecked = checkCondition({ cel, note: 'the import checks the condition' }).ok;

  if (foreign.length === 0 && isChecked) {
    return { kind: 'condition', cel, attention: [] };
  }

  const reason =
    foreign.length > 0
      ? `its condition reads ${foreign.join(', ')}, which v2 reads differently or not at all`
      : "its condition fails v2's check";

  return role === 'grant'
    ? { kind: 'unrepresentable', reason }
    : {
        kind: 'condition',
        cel: null,
        attention: [`left out its condition, so the rule holds more: ${reason}`],
      };
}

const V1_CONDITION_NAMES = ['tool', 'effects', 'context', 'task', 'destinations', 'sources'];

// The v1 names a condition reads, by name outside its quoted text.
function collectConditionNames(cel: string): readonly string[] {
  const bare = cel.replaceAll(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/gu, '""');

  return V1_CONDITION_NAMES.filter((name) =>
    new RegExp(`(?<![.\\w])${name}(?!\\w)`, 'u').test(bare),
  );
}
