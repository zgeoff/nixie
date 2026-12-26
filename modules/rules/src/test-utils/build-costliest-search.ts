import { maxConditionChars, maxInputStringUnits } from '../condition/constants.ts';
import type { RuledAction, StoredRule } from '../types.ts';
import { buildMockRuledAction } from './build-mock-ruled-action.ts';
import { buildMockStoredRule } from './build-mock-stored-rule.ts';

export interface CostliestSearchOptions {
  readonly extraChars?: number;
  readonly extraUnits?: number;
}

// The characters before the pair that differs. Timing found the search slowest with the pair near
// the front, though not among the first few characters.
const LEAD_CHARS = 18;

// The rule whose condition searches the longest text of a call for the longest text that a condition
// can write out, and the action with that text. The two differ in one swapped pair of characters, so
// the engine compares nearly all of the sought text at each place.
export function buildCostliestSearch(options: CostliestSearchOptions = {}): {
  readonly rule: StoredRule;
  readonly action: RuledAction;
} {
  // 2-byte characters, one code apart, each its own NFC form
  const [before, common, after] = ['丁', '丂', '七'];
  const soughtChars = maxConditionChars - buildCondition('').length + (options.extraChars ?? 0);
  const lead = common.repeat(LEAD_CHARS);
  const tail = common.repeat(soughtChars - LEAD_CHARS - 2);
  const base = buildMockRuledAction();

  // the names of the action share the budget of its text
  const otherUnits = [
    base.operation,
    ...base.effects,
    ...base.cause.map((ref) => ref.type),
    base.actorID,
    'text',
  ].join('').length;

  const textUnits = maxInputStringUnits - otherUnits + (options.extraUnits ?? 0);

  return {
    rule: buildMockStoredRule({
      name: 'ferns',
      ruling: 'allow',
      effects: ['notebook.write'],
      condition: buildCondition(`${lead}${before}${after}${tail}`),
      note: 'a note',
    }),
    action: { ...base, input: { text: common.repeat(textUnits) } },
  };
}

function buildCondition(sought: string): string {
  return `args.text.contains("${sought}")`;
}
